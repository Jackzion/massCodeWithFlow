import type {
  FlowChange,
  FlowItem,
  FlowStore,
  FlowSyncResult,
  MathNotebookChange,
  MathNotebookStore,
} from '../../store/types'
import { ipcMain } from 'electron'
import {
  createDrawing,
  deleteDrawing,
  duplicateDrawing,
  listDrawings,
  readDrawing,
  renameDrawing,
  writeDrawing,
} from '../../storage/providers/markdown/drawings'
import { getVaultPath } from '../../storage/providers/markdown/runtime/paths'
import { isCloudFileNotDownloadedError } from '../../storage/providers/markdown/runtime/shared/guardedRead'
import {
  ensureSpaceDirectory,
  getSpaceStatePath,
} from '../../storage/providers/markdown/runtime/spaces'
import {
  readSpaceState,
  writeSpaceStateImmediate,
} from '../../storage/providers/markdown/runtime/spaceState'
import { store } from '../../store'

// Ответ math:read c облачным плейсхолдером вместо state: renderer получает
// пустой store с флагом pending и ретраит чтение после докачки.
interface MathNotebookReadResult extends MathNotebookStore {
  pending?: boolean
}

function readMathState(statePath: string): MathNotebookStore {
  const state = readSpaceState<MathNotebookStore>(statePath, { fresh: true })
  if (state) {
    return {
      sheets: Array.isArray(state.sheets) ? state.sheets : [],
      activeSheetId: state.activeSheetId ?? null,
    }
  }

  const legacy = {
    sheets: store.mathNotebook.get('sheets') ?? [],
    activeSheetId: store.mathNotebook.get('activeSheetId') ?? null,
  }
  if (legacy.sheets.length)
    writeSpaceStateImmediate(statePath, legacy)
  return legacy
}

export function registerSpacesHandlers() {
  ipcMain.handle('spaces:math:read', () => {
    const vaultPath = getVaultPath()
    if (!vaultPath) {
      return {
        sheets: [],
        activeSheetId: null,
      } satisfies MathNotebookStore
    }

    ensureSpaceDirectory(vaultPath, 'math')
    const statePath = getSpaceStatePath(vaultPath, 'math')

    try {
      return readMathState(statePath)
    }
    catch (error) {
      if (!isCloudFileNotDownloadedError(error)) {
        throw error
      }

      // .state.yaml ещё не докачан из облака: guarded-чтение уже поставило
      // его в приоритетную докачку, renderer ретраит по флагу pending.
      return {
        sheets: [],
        activeSheetId: null,
        pending: true,
      } satisfies MathNotebookReadResult
    }
  })

  ipcMain.handle('spaces:math:write', (_, changes: MathNotebookChange[]) => {
    const vaultPath = getVaultPath()

    ensureSpaceDirectory(vaultPath, 'math')
    const statePath = getSpaceStatePath(vaultPath, 'math')
    const state = readMathState(statePath)

    for (const change of changes) {
      switch (change.type) {
        case 'create':
          if (!state.sheets.some(sheet => sheet.id === change.sheet.id))
            state.sheets.push(change.sheet)
          break
        case 'edit': {
          const sheet = state.sheets.find(sheet => sheet.id === change.id)
          if (sheet)
            Object.assign(sheet, change.fields)
          break
        }
        case 'delete':
          state.sheets = state.sheets.filter(sheet => sheet.id !== change.id)
          break
        case 'select':
          state.activeSheetId = change.id
          break
      }
    }

    if (!state.sheets.some(sheet => sheet.id === state.activeSheetId))
      state.activeSheetId = state.sheets[0]?.id ?? null

    writeSpaceStateImmediate(statePath, state)
  })

  // flow:read responds with a cloud placeholder instead of state: the
  // renderer gets an empty store with a pending flag and retries the read
  // after the download completes.
  interface FlowReadResult extends FlowStore {
    pending?: boolean
  }

  function readFlowState(statePath: string): FlowStore {
    const state = readSpaceState<FlowStore>(statePath, { fresh: true })
    if (state) {
      return {
        items: Array.isArray(state.items) ? state.items : [],
      }
    }

    return { items: [] }
  }

  ipcMain.handle('spaces:flow:read', () => {
    const vaultPath = getVaultPath()
    if (!vaultPath) {
      return {
        items: [],
      } satisfies FlowStore
    }

    ensureSpaceDirectory(vaultPath, 'flow')
    const statePath = getSpaceStatePath(vaultPath, 'flow')

    try {
      return readFlowState(statePath)
    }
    catch (error) {
      if (!isCloudFileNotDownloadedError(error)) {
        throw error
      }

      return {
        items: [],
        pending: true,
      } satisfies FlowReadResult
    }
  })

  ipcMain.handle('spaces:flow:write', (_, changes: FlowChange[]) => {
    const vaultPath = getVaultPath()

    ensureSpaceDirectory(vaultPath, 'flow')
    const statePath = getSpaceStatePath(vaultPath, 'flow')
    const state = readFlowState(statePath)

    for (const change of changes) {
      switch (change.type) {
        case 'create':
          if (!state.items.some(item => item.id === change.item.id))
            state.items.push(change.item)
          break
        case 'edit': {
          const item = state.items.find(item => item.id === change.id)
          if (item)
            Object.assign(item, change.fields)
          break
        }
        case 'delete':
          state.items = state.items.filter(item => item.id !== change.id)
          break
      }
    }

    writeSpaceStateImmediate(statePath, state)
  })

  // Remote sync merges a fixed-shape FlowItem list into the local store.
  // Matching titles (trim + case-insensitive) only get isComplete/completed
  // overwritten; unknown titles are created with every field copied over.
  function normalizeFlowTitle(title: string): string {
    return title.trim().toLowerCase()
  }

  function applyFlowSync(
    state: FlowStore,
    remoteItems: Array<Partial<FlowItem>>,
  ): FlowSyncResult {
    const result: FlowSyncResult = {
      created: 0,
      updated: 0,
      skipped: 0,
    }

    for (const remote of remoteItems) {
      const title
        = typeof remote?.title === 'string' ? remote.title.trim() : ''
      if (!title) {
        result.skipped++
        continue
      }

      const isComplete = remote.isComplete === true
      const completed
        = typeof remote.completed === 'string' && remote.completed
          ? remote.completed
          : null

      const matches = state.items.filter(
        item => normalizeFlowTitle(item.title) === normalizeFlowTitle(title),
      )

      if (matches.length) {
        for (const item of matches) {
          item.isComplete = isComplete
          item.completed = completed
        }
        result.updated += matches.length
        continue
      }

      state.items.push({
        id: state.items.reduce((max, entry) => Math.max(max, entry.id), 0) + 1,
        title,
        description:
          typeof remote.description === 'string' ? remote.description : '',
        author: typeof remote.author === 'string' ? remote.author : '',
        created:
          typeof remote.created === 'string' && remote.created
            ? remote.created
            : new Date().toISOString(),
        completed,
        isComplete,
        tags: Array.isArray(remote.tags)
          ? remote.tags.filter(tag => typeof tag === 'string')
          : [],
      })
      result.created++
    }

    return result
  }

  ipcMain.handle('spaces:flow:sync', async () => {
    const configuredUrl = store.preferences.get('flow.syncUrl')
    const syncUrl
      = typeof configuredUrl === 'string' ? configuredUrl.trim() : ''
    if (!syncUrl) {
      throw new Error('FLOW_SYNC_URL_MISSING')
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 30_000)
    let remoteItems: Array<Partial<FlowItem>>
    try {
      const response = await fetch(syncUrl, { signal: controller.signal })
      if (!response.ok) {
        throw new Error(`FLOW_SYNC_HTTP_${response.status}`)
      }
      remoteItems = await response.json()
      if (!Array.isArray(remoteItems)) {
        throw new TypeError('FLOW_SYNC_INVALID_RESPONSE')
      }
    }
    finally {
      clearTimeout(timeout)
    }

    const vaultPath = getVaultPath()
    ensureSpaceDirectory(vaultPath, 'flow')
    const statePath = getSpaceStatePath(vaultPath, 'flow')
    const state = readFlowState(statePath)
    const result = applyFlowSync(state, remoteItems)
    writeSpaceStateImmediate(statePath, state)
    return result
  })

  ipcMain.handle('spaces:drawings:list', () => {
    const vaultPath = getVaultPath()
    if (!vaultPath) {
      return []
    }

    return listDrawings(vaultPath)
  })

  ipcMain.handle('spaces:drawings:read', (_, payload: { id: string }) => {
    const vaultPath = getVaultPath()
    if (!vaultPath) {
      return null
    }

    return readDrawing(vaultPath, payload.id)
  })

  ipcMain.handle(
    'spaces:drawings:write',
    (_, payload: { id: string, content: string }) => {
      const vaultPath = getVaultPath()
      if (!vaultPath) {
        return null
      }

      return writeDrawing(vaultPath, payload.id, payload.content)
    },
  )

  ipcMain.handle(
    'spaces:drawings:create',
    (_, payload: { name?: string | null } | null) => {
      const vaultPath = getVaultPath()
      if (!vaultPath) {
        return null
      }

      return createDrawing(vaultPath, payload?.name)
    },
  )

  ipcMain.handle(
    'spaces:drawings:rename',
    (_, payload: { id: string, name: string }) => {
      const vaultPath = getVaultPath()
      if (!vaultPath) {
        return null
      }

      return renameDrawing(vaultPath, payload.id, payload.name)
    },
  )

  ipcMain.handle('spaces:drawings:duplicate', (_, payload: { id: string }) => {
    const vaultPath = getVaultPath()
    if (!vaultPath) {
      return null
    }

    return duplicateDrawing(vaultPath, payload.id)
  })

  ipcMain.handle('spaces:drawings:delete', (_, payload: { id: string }) => {
    const vaultPath = getVaultPath()
    if (!vaultPath) {
      return { deleted: false }
    }

    return deleteDrawing(vaultPath, payload.id)
  })
}
