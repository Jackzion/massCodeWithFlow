import type { AiResult } from '~/shared/ai'
import type {
  AiSemanticConfigure,
  AiSemanticSource,
  AiSemanticStatus,
} from '~/shared/aiSemantic'
import { useSonner } from '@/composables/useSonner'
import { i18n, ipc } from '@/electron'
import { isWindows } from '@/utils'
import { useIntervalFn } from '@vueuse/core'

export function useAiSemanticSearch() {
  const { sonner } = useSonner()
  const status = ref<AiSemanticStatus>()
  const busy = ref(false)
  const sources: AiSemanticSource[] = ['off', 'builtin', 'remote']
  // The picker is driven by this local choice, not by status.source: the
  // remote form must be reachable before the endpoint is fully configured.
  const selectedSource = ref<AiSemanticSource>('off')
  const remoteURL = ref('')
  const remoteModel = ref('')
  // Empty key keeps the stored credential: the secret never round-trips.
  const remoteKey = ref('')
  let remoteFormInitialized = false
  const builtinErrorText = computed(() => {
    const error = status.value?.builtin.error
    if (!error)
      return ''
    return i18n.t(
      `ai.semantic.builtin.errors.${error === 'runtime' && isWindows ? 'runtimeWindows' : error}`,
    )
  })
  const indexText = computed(() => {
    const index = status.value?.index
    if (!index || index.state === 'error' || index.state === 'off')
      return ''
    if (index.state === 'indexing') {
      return index.total
        ? i18n.t('ai.semantic.indexing', {
            done: index.done ?? 0,
            total: index.total,
          })
        : i18n.t('ai.semantic.preparing')
    }
    return i18n.t('ai.semantic.indexed', { count: index.indexed })
  })

  async function load() {
    try {
      const result = (await ipc.invoke(
        'system:ai:semantic',
        null,
      )) as AiResult<AiSemanticStatus>
      if (result.ok) {
        status.value = result.data
        if (!remoteFormInitialized) {
          remoteFormInitialized = true
          selectedSource.value = result.data.source
          remoteURL.value = result.data.remote.baseURL
          remoteModel.value = result.data.remote.model
        }
      }
    }
    catch {}
  }
  async function request(
    channel: `system:ai:semantic-${'configure' | 'download' | 'cancel' | 'remove' | 'retry'}`,
    input: AiSemanticConfigure | null = null,
  ) {
    if (busy.value)
      return false
    busy.value = true
    try {
      const result = (await ipc.invoke(
        channel,
        input,
      )) as AiResult<AiSemanticStatus>
      if (!result.ok) {
        sonner({ type: 'error', message: i18n.t(`ai.errors.${result.error}`) })
        return false
      }
      status.value = result.data
      return true
    }
    catch {
      sonner({ type: 'error', message: i18n.t('ai.errors.connection') })
      return false
    }
    finally {
      busy.value = false
    }
  }
  async function selectSource(value: unknown) {
    if (typeof value !== 'string' || value === selectedSource.value)
      return
    selectedSource.value = value as AiSemanticSource
    // Picking "remote" only reveals the form: the endpoint is submitted from
    // it via saveRemote once the model name is filled in.
    if (value === 'remote')
      return
    await request('system:ai:semantic-configure', {
      source: value as AiSemanticSource,
    })
  }

  async function saveRemote() {
    return request('system:ai:semantic-configure', {
      source: 'remote',
      remote: {
        baseURL: remoteURL.value,
        model: remoteModel.value,
        apiKey: remoteKey.value || undefined,
      },
    })
  }

  async function testRemote() {
    if (busy.value)
      return
    busy.value = true
    try {
      const result = (await ipc.invoke('system:ai:semantic-test', {
        baseURL: remoteURL.value,
        model: remoteModel.value,
        apiKey: remoteKey.value || undefined,
      })) as AiResult<{ dims: number }>
      if (!result.ok) {
        sonner({ type: 'error', message: i18n.t(`ai.errors.${result.error}`) })
        return
      }
      sonner({
        type: 'success',
        message: i18n.t('ai.semantic.remote.testOk', {
          dims: result.data.dims,
        }),
      })
    }
    catch {
      sonner({ type: 'error', message: i18n.t('ai.errors.connection') })
    }
    finally {
      busy.value = false
    }
  }
  const downloadModel = () => request('system:ai:semantic-download')
  const cancelDownload = () => request('system:ai:semantic-cancel')
  const removeModel = () => request('system:ai:semantic-remove')
  const retryIndex = () => request('system:ai:semantic-retry')

  const { pause, resume } = useIntervalFn(load, 1000, { immediate: false })
  // Опрос идёт и пока индекс не достроен: main запускает сборку сам, UI не должен застыть на «0».
  watch(
    () =>
      status.value?.index.state === 'indexing'
      || (status.value?.index.state === 'idle' && !status.value.index.complete)
      || status.value?.builtin.state === 'downloading',
    active => (active ? resume() : pause()),
  )
  onMounted(load)

  return {
    status,
    busy,
    sources,
    selectedSource,
    indexText,
    builtinErrorText,
    remoteURL,
    remoteModel,
    remoteKey,
    selectSource,
    saveRemote,
    testRemote,
    downloadModel,
    cancelDownload,
    removeModel,
    retryIndex,
  }
}
