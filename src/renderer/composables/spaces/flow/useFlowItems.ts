import type { FlowChange, FlowItem, FlowSyncResult } from '~/main/store/types'
import {
  markPersistedStorageMutation,
  markUserEdit,
} from '@/composables/useStorageMutation'
import { i18n, ipc } from '@/electron'

export type FlowStatusFilter = 'all' | 'open' | 'done'

const items = ref<FlowItem[]>([])
const selectedId = ref<number | null>(null)
const searchQuery = ref('')
const statusFilter = ref<FlowStatusFilter>('all')
// Items toggled in the current view stay visible until the status filter
// or the search query changes.
const filterExemptions = ref<Set<string>>(new Set())
let initialized = false

// Persist is blocked until the first successful read from disk: a write
// would overwrite the .state.yaml not yet downloaded from the cloud.
let hasAuthoritativeState = false
let cloudRetryTimer: ReturnType<typeof setTimeout> | null = null

// Cloud download state of the flow space: while true, the space shows a
// sync indicator and blocks record creation.
const isCloudSyncing = ref(false)

// Remote sync in progress: the space shows a spinner on the sync button.
const isSyncing = ref(false)

// Kept in sync with the vault reconcile retry in the main process.
const CLOUD_RETRY_MS = 3000

const selectedItem = computed(
  () => items.value.find(item => item.id === selectedId.value) ?? null,
)

// Toggle exemptions reset as soon as the view filters change.
watch(
  [statusFilter, searchQuery],
  () => {
    filterExemptions.value = new Set()
  },
  { flush: 'sync' },
)

const filteredItems = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()

  return items.value
    .filter((item) => {
      if (!filterExemptions.value.has(item.id)) {
        if (statusFilter.value === 'open' && item.isComplete)
          return false
        if (statusFilter.value === 'done' && !item.isComplete)
          return false
      }
      if (!query)
        return true

      return [item.title, item.description, item.author, item.tags.join(' ')]
        .join('\n')
        .toLowerCase()
        .includes(query)
    })
    .slice()
    .sort((a, b) => b.created.localeCompare(a.created))
})

function clearCloudRetryTimer() {
  if (cloudRetryTimer) {
    clearTimeout(cloudRetryTimer)
    cloudRetryTimer = null
  }
}

let pendingChanges: FlowChange[] = []
let saveTimer: ReturnType<typeof setTimeout> | undefined
let writing: Promise<void> | undefined
let revision = 0

async function writePendingChanges() {
  while (pendingChanges.length) {
    const changes = pendingChanges
    pendingChanges = []
    try {
      await ipc.invoke('spaces:flow:write', changes)
      markPersistedStorageMutation()
    }
    catch (error) {
      pendingChanges = [...changes, ...pendingChanges]
      throw error
    }
  }
}

function flushPendingWrites(): Promise<void> {
  clearTimeout(saveTimer)
  writing ??= writePendingChanges().finally(() => {
    writing = undefined
  })
  return writing
}

function persist(changes: FlowChange[], debounce = false) {
  if (!hasAuthoritativeState)
    return

  revision++
  const previous = pendingChanges.at(-1)
  const next = changes[0]
  if (
    debounce
    && previous?.type === 'edit'
    && next.type === 'edit'
    && previous.id === next.id
  ) {
    // Consecutive edits of the same item merge into a single change.
    pendingChanges.pop()
    changes = [
      {
        type: 'edit',
        id: next.id,
        fields: { ...previous.fields, ...next.fields },
      },
    ]
  }
  pendingChanges.push(...changes)
  const flush = () => {
    void flushPendingWrites().catch(console.error)
  }
  if (debounce) {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(flush, 500)
  }
  else {
    flush()
  }
}

async function loadFromDisk() {
  await flushPendingWrites()
  const pendingRevision = revision
  const data = await ipc.invoke('spaces:flow:read', null)
  if (pendingRevision !== revision)
    return

  // .state.yaml is not downloaded from the cloud yet: retry the read until
  // the main process serves the real state (the download is already queued).
  if (data?.pending) {
    isCloudSyncing.value = true
    clearCloudRetryTimer()
    cloudRetryTimer = setTimeout(() => {
      cloudRetryTimer = null
      void loadFromDisk()
    }, CLOUD_RETRY_MS)
    return
  }

  clearCloudRetryTimer()
  hasAuthoritativeState = true
  isCloudSyncing.value = false
  items.value = Array.isArray(data?.items) ? data.items : []
  if (
    selectedId.value
    && !items.value.some(item => item.id === selectedId.value)
  ) {
    selectedId.value = null
  }
}

function resetFlowItems() {
  clearCloudRetryTimer()
  clearTimeout(saveTimer)
  pendingChanges = []
  revision++
  items.value = []
  selectedId.value = null
  initialized = false
  hasAuthoritativeState = false
  isCloudSyncing.value = false
}

export function useFlowItems() {
  async function init() {
    if (initialized) {
      return
    }
    await loadFromDisk()
    // The flag is set after a successful read: a rejected read keeps init
    // incomplete so the next space activation retries the load.
    initialized = true
  }

  async function reloadFromDisk() {
    await loadFromDisk()
  }

  // Pulls the remote FlowItem list into the vault state. Pending local edits
  // are flushed first so the main-side read-modify-write cannot miss them.
  async function syncFromRemote(): Promise<FlowSyncResult> {
    isSyncing.value = true
    try {
      await flushPendingWrites()
      const result = await ipc.invoke<null, FlowSyncResult>(
        'spaces:flow:sync',
        null,
      )
      await loadFromDisk()
      return result
    }
    finally {
      isSyncing.value = false
    }
  }

  function markStale() {
    initialized = false
  }

  function createItem(): string | undefined {
    // While the state is downloading from the cloud, a new record can
    // neither be saved nor survive the real state arrival: creation is
    // blocked.
    if (isCloudSyncing.value) {
      return
    }

    const item: FlowItem = {
      id: items.value.reduce((max, entry) => Math.max(max, entry.id), 0) + 1,
      title: i18n.t('spaces.flow.untitled'),
      description: '',
      author: '',
      created: new Date().toISOString(),
      completed: null,
      isComplete: false,
      tags: [],
    }
    items.value = [item, ...items.value]
    selectedId.value = item.id
    persist([{ type: 'create', item }])

    return item.id
  }

  function deleteItem(id: number) {
    const index = items.value.findIndex(item => item.id === id)
    if (index === -1)
      return

    const next = [...items.value]
    next.splice(index, 1)
    items.value = next

    if (selectedId.value === id) {
      selectedId.value = next[Math.min(index, next.length - 1)]?.id ?? null
    }
    persist([{ type: 'delete', id }])
  }

  function selectItem(id: number) {
    selectedId.value = id
  }

  function updateItem(id: number, fields: Partial<FlowItem>, debounce = false) {
    const item = items.value.find(entry => entry.id === id)
    if (!item)
      return

    markUserEdit()
    Object.assign(item, fields)
    persist([{ type: 'edit', id, fields }], debounce)
  }

  function toggleComplete(id: number) {
    const item = items.value.find(entry => entry.id === id)
    if (!item)
      return

    const isComplete = !item.isComplete
    // Keep the toggled row visible in the current view until filters change.
    filterExemptions.value = new Set(filterExemptions.value).add(id)
    updateItem(id, {
      isComplete,
      completed: isComplete ? new Date().toISOString() : null,
    })
  }

  return {
    items,
    filteredItems,
    selectedId,
    selectedItem,
    searchQuery,
    statusFilter,
    isCloudSyncing,
    isSyncing,
    init,
    reloadFromDisk,
    syncFromRemote,
    flushPendingWrites,
    markStale,
    reset: resetFlowItems,
    createItem,
    deleteItem,
    selectItem,
    updateItem,
    toggleComplete,
  }
}
