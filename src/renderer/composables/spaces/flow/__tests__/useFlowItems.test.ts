import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref, watch } from 'vue'

const invoke = vi.fn()
const markPersistedStorageMutation = vi.fn()
const markUserEdit = vi.fn()

globalThis.ref = ref
globalThis.computed = computed
globalThis.reactive = reactive
globalThis.watch = watch

vi.mock('@/electron', () => ({
  i18n: {
    t: (key: string) => key,
  },
  ipc: {
    invoke,
  },
}))

vi.mock('@/composables/useStorageMutation', () => ({
  markPersistedStorageMutation,
  markUserEdit,
}))

function createFlowItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'a',
    title: 'Print slow',
    description: 'init too slow',
    author: 'hjz',
    created: '2026-01-01T00:00:00.000Z',
    completed: null,
    isComplete: false,
    tags: ['perf'],
    ...overrides,
  }
}

describe('useFlowItems', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    invoke.mockResolvedValue({ items: [] })
  })

  it('loads again after reset', async () => {
    const { useFlowItems } = await import('../useFlowItems')
    const flow = useFlowItems()

    await flow.init()
    expect(invoke).toHaveBeenCalledTimes(1)

    flow.reset()
    await flow.init()

    expect(invoke).toHaveBeenCalledTimes(2)
  })

  it('creates, edits, toggles and deletes items through flow changes', async () => {
    const { useFlowItems } = await import('../useFlowItems')
    const flow = useFlowItems()

    await flow.init()

    const id = flow.createItem()
    expect(id).toBeDefined()
    expect(flow.selectedId.value).toBe(id)
    expect(markUserEdit).not.toHaveBeenCalled()

    flow.updateItem(id!, { title: 'Requirement' })
    expect(markUserEdit).toHaveBeenCalledTimes(1)

    flow.toggleComplete(id!)
    expect(flow.selectedItem.value?.isComplete).toBe(true)
    expect(flow.selectedItem.value?.completed).toBeTruthy()

    flow.toggleComplete(id!)
    expect(flow.selectedItem.value?.isComplete).toBe(false)
    expect(flow.selectedItem.value?.completed).toBeNull()

    flow.deleteItem(id!)
    expect(flow.items.value).toHaveLength(0)
    expect(flow.selectedId.value).toBeNull()

    await flow.flushPendingWrites()
    const types = invoke.mock.calls
      .filter(([channel]) => channel === 'spaces:flow:write')
      .flatMap(([, changes]) =>
        (changes as Array<{ type: string }>).map(change => change.type),
      )
    expect(types).toContain('create')
    expect(types).toContain('edit')
    expect(types).toContain('delete')
    expect(markPersistedStorageMutation).toHaveBeenCalled()
  })

  it('filters items by status and search query', async () => {
    const { useFlowItems } = await import('../useFlowItems')
    const flow = useFlowItems()
    invoke.mockResolvedValue({
      items: [
        createFlowItem(),
        createFlowItem({
          id: 'b',
          title: 'Login bug',
          description: 'redirect loop',
          author: 'amy',
          created: '2026-01-02T00:00:00.000Z',
          completed: '2026-01-03T00:00:00.000Z',
          isComplete: true,
          tags: [],
        }),
      ],
    })

    await flow.init()

    expect(flow.filteredItems.value.map(item => item.id)).toEqual(['b', 'a'])

    flow.statusFilter.value = 'open'
    expect(flow.filteredItems.value.map(item => item.id)).toEqual(['a'])

    flow.statusFilter.value = 'done'
    expect(flow.filteredItems.value.map(item => item.id)).toEqual(['b'])

    flow.statusFilter.value = 'all'
    flow.searchQuery.value = 'redirect'
    expect(flow.filteredItems.value.map(item => item.id)).toEqual(['b'])
  })

  it('merges debounced edits of the same item into one change', async () => {
    const { useFlowItems } = await import('../useFlowItems')
    const flow = useFlowItems()
    invoke.mockResolvedValue({
      items: [createFlowItem()],
    })

    await flow.init()

    flow.updateItem('a', { title: 'Slow' }, true)
    flow.updateItem('a', { description: 'init slow' }, true)
    await flow.flushPendingWrites()

    const writes = invoke.mock.calls.filter(
      ([channel]) => channel === 'spaces:flow:write',
    )
    const edits = writes.flatMap(([, changes]) =>
      (
        changes as Array<{ type: string, fields?: Record<string, unknown> }>
      ).filter(change => change.type === 'edit'),
    )
    expect(edits).toHaveLength(1)
    expect(edits[0]?.fields).toMatchObject({
      title: 'Slow',
      description: 'init slow',
    })
  })

  it('keeps a toggled item visible until the view filters change', async () => {
    const { useFlowItems } = await import('../useFlowItems')
    const flow = useFlowItems()
    invoke.mockResolvedValue({
      items: [createFlowItem()],
    })

    await flow.init()
    flow.statusFilter.value = 'open'
    expect(flow.filteredItems.value.map(item => item.id)).toEqual(['a'])

    // Marking the item done keeps the row in the current view.
    flow.toggleComplete('a')
    expect(flow.filteredItems.value.map(item => item.id)).toEqual(['a'])

    // Switching filters drops the exemption: the normal rules apply again.
    flow.statusFilter.value = 'done'
    expect(flow.filteredItems.value.map(item => item.id)).toEqual(['a'])
    flow.statusFilter.value = 'open'
    expect(flow.filteredItems.value).toEqual([])
  })

  it('flushes pending edits before remote sync and reloads after', async () => {
    const { useFlowItems } = await import('../useFlowItems')
    const flow = useFlowItems()
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'spaces:flow:write')
        return
      if (channel === 'spaces:flow:sync')
        return { created: 1, updated: 2, skipped: 0 }
      return { items: [createFlowItem()] }
    })

    await flow.init()
    flow.updateItem('a', { title: 'Edited' }, true)

    const result = await flow.syncFromRemote()

    expect(result).toEqual({ created: 1, updated: 2, skipped: 0 })
    expect(flow.isSyncing.value).toBe(false)

    const channels = invoke.mock.calls.map(([channel]) => channel)
    const syncIndex = channels.indexOf('spaces:flow:sync')
    const readIndex = channels.lastIndexOf('spaces:flow:read')
    // The debounced edit is written before the sync merges server-side.
    expect(channels.indexOf('spaces:flow:write')).toBeLessThan(syncIndex)
    expect(syncIndex).toBeLessThan(readIndex)
  })

  it('reports the sync as failed when the handler rejects', async () => {
    const { useFlowItems } = await import('../useFlowItems')
    const flow = useFlowItems()
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'spaces:flow:sync')
        throw new Error('FLOW_SYNC_HTTP_500')
      return { items: [] }
    })

    await flow.init()
    await expect(flow.syncFromRemote()).rejects.toThrow('FLOW_SYNC_HTTP_500')
    expect(flow.isSyncing.value).toBe(false)
  })
})
