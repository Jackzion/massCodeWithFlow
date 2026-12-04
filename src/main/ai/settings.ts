import type { AiConfigure, AiProvider, AiSettings } from '../../shared/ai'
import type {
  AiSemanticConfigure,
  AiSemanticSource,
} from '../../shared/aiSemantic'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { safeStorage } from 'electron'
import Store from 'electron-store'
import {
  AI_DEFAULT_URLS,
  AI_PROVIDERS,
  isLocalAiProvider,
} from '../../shared/ai'
import { isSafeStorageUsable } from '../store/module/httpSecretsAvailability'
import { AiError } from './errors'
import { isBuiltinSupported } from './semantic/builtinModel'

interface SavedProfile {
  baseURL: string
  model: string
  models?: string[]
  encryptedKey?: string
}
interface SavedSettings {
  userInstructions: string
  provider: AiProvider
  // 'provider' остался в настройках dev-сборок, где можно было подключить свой сервер эмбеддингов.
  semanticSource: AiSemanticSource | 'provider'
  // OpenAI-compatible /v1/embeddings endpoint for the remote semantic source.
  semanticRemote: SavedProfile
  profiles: Record<AiProvider, SavedProfile>
}
const settings = new Store<SavedSettings>({
  name: 'ai-settings',
  cwd: 'v2',
  defaults: {
    provider: 'openai',
    userInstructions: '',
    semanticSource: 'off',
    semanticRemote: { baseURL: 'http://localhost:11434/v1', model: '' },
    profiles: Object.fromEntries(
      AI_PROVIDERS.map(provider => [
        provider,
        { baseURL: AI_DEFAULT_URLS[provider], model: '' },
      ]),
    ) as SavedSettings['profiles'],
  },
})

export function canonicalAiURL(provider: AiProvider, value: string): string {
  try {
    const url = new URL(value.trim())
    if (
      !['http:', 'https:'].includes(url.protocol)
      || url.username
      || url.password
      || url.search
      || url.hash
    ) {
      throw new AiError('invalidRequest')
    }
    const canonical = url.toString().replace(/\/+$/, '')
    if (!isLocalAiProvider(provider) && canonical !== AI_DEFAULT_URLS[provider])
      throw new AiError('invalidRequest')
    return canonical
  }
  catch {
    throw new AiError('invalidRequest')
  }
}

function encryptionAvailable(): boolean {
  try {
    return isSafeStorageUsable({
      platform: process.platform,
      backend:
        process.platform === 'linux'
          ? safeStorage.getSelectedStorageBackend()
          : undefined,
      encryptionAvailable: safeStorage.isEncryptionAvailable(),
    })
  }
  catch {
    return false
  }
}

function decrypt(profile: SavedProfile): string | undefined {
  if (!profile.encryptedKey || !encryptionAvailable())
    return undefined
  try {
    return safeStorage.decryptString(
      Buffer.from(profile.encryptedKey, 'base64'),
    )
  }
  catch {
    return undefined
  }
}

// A remote embeddings endpoint may live on any LAN host, so unlike the chat
// providers its URL is not pinned to a default: only the shape is validated.
export function canonicalSemanticRemoteURL(value: string): string {
  try {
    const url = new URL(value.trim())
    if (
      !['http:', 'https:'].includes(url.protocol)
      || url.username
      || url.password
      || url.search
      || url.hash
    ) {
      throw new AiError('invalidRequest')
    }
    return url.toString().replace(/\/+$/, '')
  }
  catch {
    throw new AiError('invalidRequest')
  }
}

function encryptSemanticKey(value: string): string {
  if (!encryptionAvailable())
    throw new AiError('encryptionUnavailable')
  return safeStorage.encryptString(value).toString('base64')
}

function getSemanticRemote(): {
  baseURL: string
  model: string
  apiKey: string | undefined
} {
  const profile = settings.get('semanticRemote')
  return {
    baseURL: profile.baseURL.trim(),
    model: profile.model.trim(),
    apiKey: decrypt(profile),
  }
}

export function getAiSettings(): AiSettings {
  const profiles = settings.get('profiles')
  const publicProfiles = {} as AiSettings['profiles']
  for (const provider of AI_PROVIDERS) {
    const profile = profiles[provider] ?? {
      baseURL: AI_DEFAULT_URLS[provider],
      model: '',
    }
    const key = decrypt(profile)
    publicProfiles[provider] = {
      baseURL: profile.baseURL,
      model: profile.model,
      models: profile.models ?? [],
      hasKey: Boolean(key),
      ...(key
        ? {
            keyPreview:
              key.length > 12
                ? `${key.slice(0, 5)}...${key.slice(-4)}`
                : '••••••••',
          }
        : {}),
      hasStoredKey: Boolean(profile.encryptedKey),
    }
  }
  return {
    provider: settings.get('provider'),
    userInstructions: settings.get('userInstructions') ?? '',
    profiles: publicProfiles,
    encryptionAvailable: encryptionAvailable(),
  }
}

export function configureAi(input: AiConfigure): AiSettings {
  const baseURL = canonicalAiURL(input.provider, input.baseURL)
  const profiles = settings.get('profiles')
  const previous = profiles[input.provider] ?? {
    baseURL: AI_DEFAULT_URLS[input.provider],
    model: '',
  }
  const profile: SavedProfile = { baseURL, model: input.model }
  if (input.apiKey === undefined && previous.baseURL === baseURL) {
    profile.encryptedKey = previous.encryptedKey
    profile.models = previous.models
  }
  if (typeof input.apiKey === 'string') {
    if (!encryptionAvailable())
      throw new AiError('encryptionUnavailable')
    profile.encryptedKey = safeStorage
      .encryptString(input.apiKey)
      .toString('base64')
  }
  settings.set('profiles', { ...profiles, [input.provider]: profile })
  settings.set('provider', input.provider)
  if (input.userInstructions !== undefined)
    settings.set('userInstructions', input.userInstructions)
  return getAiSettings()
}

export function getAiConnection() {
  const provider = settings.get('provider')
  const profile = settings.get('profiles')[provider] ?? {
    baseURL: AI_DEFAULT_URLS[provider],
    model: '',
  }
  const baseURL = canonicalAiURL(provider, profile.baseURL)
  const apiKey = decrypt(profile)
  if ((profile.encryptedKey || !isLocalAiProvider(provider)) && !apiKey)
    throw new AiError('keyUnavailable')
  return {
    provider,
    baseURL,
    model: profile.model,
    apiKey,
    userInstructions: settings.get('userInstructions') ?? '',
  }
}

export function rememberAiModels(
  connection: { provider: AiProvider, baseURL: string, apiKey?: string },
  models: string[],
) {
  const profiles = settings.get('profiles')
  const profile = profiles[connection.provider]
  // A request completing after a credential/endpoint change must not restore
  // the old account's catalog. Model selection alone does not invalidate it.
  if (
    !profile
    || profile.baseURL !== connection.baseURL
    || decrypt(profile) !== connection.apiKey
  ) {
    return
  }
  settings.set('profiles', {
    ...profiles,
    [connection.provider]: { ...profile, models },
  })
}

export function getAiSemanticSettings(): {
  source: AiSemanticSource
  remote: { baseURL: string, model: string, apiKey: string | undefined }
} {
  // Настройки, перенесённые с Mac на Apple silicon, сохраняют выбор, который Intel Mac не может выполнить.
  const remote = getSemanticRemote()
  const saved = settings.get('semanticSource')
  const source
    = saved === 'remote' && remote.baseURL && remote.model
      ? 'remote'
      : saved === 'builtin' && isBuiltinSupported()
        ? 'builtin'
        : 'off'
  return { source, remote }
}

export function configureAiSemantic(input: AiSemanticConfigure) {
  settings.set('semanticSource', input.source)
  if (!input.remote)
    return

  const baseURL = canonicalSemanticRemoteURL(input.remote.baseURL)
  const previous = settings.get('semanticRemote')
  const profile: SavedProfile = {
    baseURL,
    model: input.remote.model.trim(),
  }
  // The stored key is only kept when the endpoint did not change: a request
  // completing after a key/endpoint change must not resurrect the old one.
  if (input.remote.apiKey === undefined && previous.baseURL === baseURL)
    profile.encryptedKey = previous.encryptedKey
  if (typeof input.remote.apiKey === 'string')
    profile.encryptedKey = encryptSemanticKey(input.remote.apiKey)
  settings.set('semanticRemote', profile)
}
