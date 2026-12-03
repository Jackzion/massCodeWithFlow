import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import yaml from 'js-yaml'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setDatalessProbeForTests } from '../../../storage/providers/markdown/runtime/shared/cloudFiles'
import { store } from '../../../store'

const registeredHandlers = new Map<string, (...args: any[]) => unknown>()
const handle = vi.fn(
  (channel: string, handler: (...args: any[]) => unknown) => {
    registeredHandlers.set(channel, handler)
  },
)
const getVaultPath = vi.fn(() => '/fallback-vault')
const createDrawing = vi.fn(() => ({
  id: 'Untitled',
  name: 'Untitled',
  createdAt: 1,
  updatedAt: 1,
}))

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [],
  },
  ipcMain: {
    handle,
  },
}))

vi.mock('../../../storage/providers/markdown/drawings', () => ({
  createDrawing,
  deleteDrawing: vi.fn(),
  duplicateDrawing: vi.fn(),
  listDrawings: vi.fn(),
  readDrawing: vi.fn(),
  renameDrawing: vi.fn(),
  writeDrawing: vi.fn(),
}))

vi.mock('../../../storage/providers/markdown/runtime/paths', () => ({
  getVaultPath,
}))

vi.mock('../../../storage/providers/markdown/runtime/spaces', () => ({
  ensureSpaceDirectory: vi.fn(),
  getSpaceStatePath: (vaultPath: string) => path.join(vaultPath, '.state.yaml'),
}))

vi.mock('../../../store', () => ({
  store: {
    mathNotebook: {
      get: vi.fn(),
    },
    preferences: {
      get: vi.fn(),
      set: vi.fn(),
    },
  },
}))

beforeEach(() => {
  registeredHandlers.clear()
  vi.clearAllMocks()
  // Windows: fs.stat always reports blocks === 0, so without the probe
  // override every file looks like a cloud placeholder.
  setDatalessProbeForTests(() => false)
})

describe('registerSpacesHandlers', () => {
  it('creates drawings using the shared vault path resolver', async () => {
    const { registerSpacesHandlers } = await import('../spaces')

    registerSpacesHandlers()

    const result = await registeredHandlers.get('spaces:drawings:create')?.(
      undefined,
      null,
    )

    expect(getVaultPath).toHaveBeenCalled()
    expect(createDrawing).toHaveBeenCalledWith('/fallback-vault', undefined)
    expect(result).toEqual({
      id: 'Untitled',
      name: 'Untitled',
      createdAt: 1,
      updatedAt: 1,
    })
  })

  it('reads an externally updated math state and preserves it when selecting or editing another sheet', async () => {
    const { registerSpacesHandlers } = await import('../spaces')
    registerSpacesHandlers()
    const vaultPath = mkdtempSync(path.join(tmpdir(), 'masscode-math-state-'))
    getVaultPath.mockReturnValueOnce(vaultPath)
    const statePath = path.join(vaultPath, '.state.yaml')
    const sheetA = {
      id: 'a',
      name: 'A',
      content: '1 + 1',
      createdAt: 1,
      updatedAt: 1,
    }
    const sheetB = {
      id: 'b',
      name: 'B',
      content: '2 + 2',
      createdAt: 2,
      updatedAt: 2,
    }
    const read = () => registeredHandlers.get('spaces:math:read')?.(undefined)
    const write = registeredHandlers.get('spaces:math:write')

    try {
      writeFileSync(
        statePath,
        yaml.dump({ sheets: [sheetA, sheetB], activeSheetId: 'a' }),
      )
      expect(read()).toMatchObject({ sheets: [sheetA, sheetB] })

      const externalSheetA = { ...sheetA, content: '1 + 10' }
      writeFileSync(
        statePath,
        yaml.dump({ sheets: [externalSheetA, sheetB], activeSheetId: 'a' }),
      )
      getVaultPath.mockReturnValueOnce(vaultPath)
      expect(read()).toMatchObject({ sheets: [externalSheetA, sheetB] })

      const nextExternalSheetA = { ...externalSheetA, content: '1 + 20' }
      writeFileSync(
        statePath,
        yaml.dump({ sheets: [nextExternalSheetA, sheetB], activeSheetId: 'a' }),
      )
      getVaultPath.mockReturnValueOnce(vaultPath)
      write?.(undefined, [
        { type: 'select', id: 'b' },
        {
          type: 'edit',
          id: 'b',
          fields: { content: '2 + 20', updatedAt: 3 },
        },
      ])
      expect(yaml.load(readFileSync(statePath, 'utf8'))).toEqual({
        activeSheetId: 'b',
        sheets: [
          nextExternalSheetA,
          { ...sheetB, content: '2 + 20', updatedAt: 3 },
        ],
      })
    }
    finally {
      rmSync(vaultPath, { recursive: true })
    }
  })

  it('applies flow changes to the space state file', async () => {
    const { registerSpacesHandlers } = await import('../spaces')
    registerSpacesHandlers()
    const vaultPath = mkdtempSync(path.join(tmpdir(), 'masscode-flow-state-'))
    const statePath = path.join(vaultPath, '.state.yaml')
    const read = () => registeredHandlers.get('spaces:flow:read')?.(undefined)
    const write = registeredHandlers.get('spaces:flow:write')
    const itemA = {
      id: 'a',
      title: 'A',
      description: 'first',
      author: 'me',
      created: '2026-01-01T00:00:00.000Z',
      completed: null,
      isComplete: false,
      tags: ['x'],
    }
    const itemB = {
      id: 'b',
      title: 'B',
      description: 'second',
      author: 'you',
      created: '2026-01-02T00:00:00.000Z',
      completed: null,
      isComplete: false,
      tags: [],
    }
    const itemC = {
      id: 'c',
      title: 'C',
      description: '',
      author: '',
      created: '2026-01-03T00:00:00.000Z',
      completed: null,
      isComplete: false,
      tags: [],
    }

    try {
      writeFileSync(statePath, yaml.dump({ items: [itemA, itemB] }))
      getVaultPath.mockReturnValueOnce(vaultPath)
      expect(read()).toMatchObject({ items: [itemA, itemB] })

      getVaultPath.mockReturnValueOnce(vaultPath)
      write?.(undefined, [
        { type: 'create', item: itemC },
        {
          type: 'edit',
          id: 'a',
          fields: {
            isComplete: true,
            completed: '2026-01-04T00:00:00.000Z',
          },
        },
        { type: 'delete', id: 'b' },
      ])
      expect(yaml.load(readFileSync(statePath, 'utf8'))).toEqual({
        items: [
          {
            ...itemA,
            isComplete: true,
            completed: '2026-01-04T00:00:00.000Z',
          },
          itemC,
        ],
      })
    }
    finally {
      rmSync(vaultPath, { recursive: true })
    }
  })

  it('returns an empty flow store when no state file exists', async () => {
    const { registerSpacesHandlers } = await import('../spaces')
    registerSpacesHandlers()
    const vaultPath = mkdtempSync(path.join(tmpdir(), 'masscode-flow-empty-'))

    try {
      getVaultPath.mockReturnValueOnce(vaultPath)
      expect(
        await registeredHandlers.get('spaces:flow:read')?.(undefined),
      ).toEqual({ items: [] })
    }
    finally {
      rmSync(vaultPath, { recursive: true })
    }
  })

  it('syncs remote flow items: matches only flip isComplete/completed, misses create full items', async () => {
    const { registerSpacesHandlers } = await import('../spaces')
    registerSpacesHandlers()
    const vaultPath = mkdtempSync(path.join(tmpdir(), 'masscode-flow-sync-'))
    const statePath = path.join(vaultPath, '.state.yaml')
    const localItem = {
      id: 'local',
      title: 'Slow Init',
      description: 'keep me',
      author: 'me',
      created: '2026-01-01T00:00:00.000Z',
      completed: null,
      isComplete: false,
      tags: ['keep'],
    }
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        // Match (trim + case-insensitive): only isComplete/completed change.
        {
          title: ' slow init ',
          description: 'remote description must be ignored',
          author: 'remote-author',
          created: '2020-01-01T00:00:00.000Z',
          completed: '2026-02-02T00:00:00.000Z',
          isComplete: true,
          tags: ['remote'],
        },
        // Miss: created with every field copied.
        {
          title: 'New Requirement',
          description: 'from remote',
          author: 'ziio',
          created: '2026-03-03T00:00:00.000Z',
          completed: null,
          isComplete: false,
          tags: ['oa'],
        },
        // Invalid: no title, skipped.
        { description: 'no title here', isComplete: true },
      ],
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.mocked(store.preferences.get).mockReturnValue(
      'https://example.com/api/flow',
    )

    try {
      writeFileSync(statePath, yaml.dump({ items: [localItem] }))
      getVaultPath.mockReturnValueOnce(vaultPath)

      const sync = registeredHandlers.get('spaces:flow:sync')
      const result = await sync?.(undefined)

      expect(fetchMock).toHaveBeenCalledWith(
        'https://example.com/api/flow',
        expect.objectContaining({ signal: expect.anything() }),
      )
      expect(result).toEqual({ created: 1, updated: 1, skipped: 1 })

      const state = yaml.load(readFileSync(statePath, 'utf8')) as {
        items: Array<Record<string, unknown>>
      }
      expect(state.items).toHaveLength(2)

      const updated = state.items.find(item => item.id === 'local')
      expect(updated).toEqual({
        ...localItem,
        isComplete: true,
        completed: '2026-02-02T00:00:00.000Z',
      })

      const created = state.items.find(
        item => item.title === 'New Requirement',
      )
      expect(created).toMatchObject({
        title: 'New Requirement',
        description: 'from remote',
        author: 'ziio',
        created: '2026-03-03T00:00:00.000Z',
        completed: null,
        isComplete: false,
        tags: ['oa'],
      })
      expect(typeof created?.id).toBe('string')
    }
    finally {
      vi.unstubAllGlobals()
      rmSync(vaultPath, { recursive: true })
    }
  })

  it('treats an empty flow state file as empty state instead of failing', async () => {
    const { registerSpacesHandlers } = await import('../spaces')
    registerSpacesHandlers()
    const vaultPath = mkdtempSync(path.join(tmpdir(), 'masscode-flow-blank-'))
    const statePath = path.join(vaultPath, '.state.yaml')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [{ title: 'From Remote', isComplete: false }],
      }),
    )
    vi.mocked(store.preferences.get).mockReturnValue(
      'https://example.com/api/flow',
    )

    try {
      // A zero-byte file (interrupted cloud transfer / external placeholder)
      // must not blow up the sync handler.
      writeFileSync(statePath, '')
      getVaultPath.mockReturnValueOnce(vaultPath)
      const read = registeredHandlers.get('spaces:flow:read')
      expect(await read?.(undefined)).toEqual({ items: [] })

      writeFileSync(statePath, '')
      getVaultPath.mockReturnValueOnce(vaultPath)
      const sync = registeredHandlers.get('spaces:flow:sync')
      const result = await sync?.(undefined)

      expect(result).toEqual({ created: 1, updated: 0, skipped: 0 })
      const state = yaml.load(readFileSync(statePath, 'utf8')) as {
        items: Array<{ title: string }>
      }
      expect(state.items.map(item => item.title)).toEqual(['From Remote'])
    }
    finally {
      vi.unstubAllGlobals()
      rmSync(vaultPath, { recursive: true })
    }
  })

  it('leaves the flow state untouched when the remote request fails', async () => {
    const { registerSpacesHandlers } = await import('../spaces')
    registerSpacesHandlers()
    const vaultPath = mkdtempSync(path.join(tmpdir(), 'masscode-flow-fail-'))
    const statePath = path.join(vaultPath, '.state.yaml')
    const items = [
      {
        id: 'a',
        title: 'A',
        description: '',
        author: '',
        created: '2026-01-01T00:00:00.000Z',
        completed: null,
        isComplete: false,
        tags: [],
      },
    ]
    const before = yaml.dump({ items })
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500 }),
    )
    vi.mocked(store.preferences.get).mockReturnValue(
      'https://example.com/api/flow',
    )

    try {
      writeFileSync(statePath, before)
      getVaultPath.mockReturnValueOnce(vaultPath)

      const sync = registeredHandlers.get('spaces:flow:sync')
      await expect(sync?.(undefined)).rejects.toThrow('FLOW_SYNC_HTTP_500')
      expect(readFileSync(statePath, 'utf8')).toBe(before)
    }
    finally {
      vi.unstubAllGlobals()
      rmSync(vaultPath, { recursive: true })
    }
  })
})
