<script setup lang="ts">
import type { TagItem } from '@/components/ui/input-tags/types'
import type { FlowRefRow } from './refs'
import { Button } from '@/components/ui/shadcn/button'
import { useDialog, useFlowItems } from '@/composables'
import { useDateFormat } from '@/composables/useDateFormat'
import { i18n } from '@/electron'
import { Trash2 } from 'lucide-vue-next'
import { resolveFlowRefs } from './refs'

const {
  items,
  selectedItem,
  updateItem,
  toggleComplete,
  deleteItem,
  flushPendingWrites,
} = useFlowItems()
const { formatDate } = useDateFormat()
const { confirm } = useDialog()

const titleModel = computed({
  get: () => selectedItem.value?.title ?? '',
  set: (value: string) => {
    if (selectedItem.value)
      updateItem(selectedItem.value.id, { title: value }, true)
  },
})

const descriptionModel = computed({
  get: () => selectedItem.value?.description ?? '',
  set: (value: string) => {
    if (selectedItem.value)
      updateItem(selectedItem.value.id, { description: value }, true)
  },
})

const authorModel = computed({
  get: () => selectedItem.value?.author ?? '',
  set: (value: string) => {
    if (selectedItem.value)
      updateItem(selectedItem.value.id, { author: value }, true)
  },
})

function applyTags(next: string[]) {
  if (!selectedItem.value)
    return
  updateItem(selectedItem.value.id, { tags: [...new Set(next)] })
}

function onCreateTag(newTag: TagItem) {
  applyTags([...(selectedItem.value?.tags ?? []), newTag.name])
}

function onAddTag(tag: TagItem) {
  applyTags([...(selectedItem.value?.tags ?? []), tag.name])
}

function onDeleteTag(deleted: TagItem) {
  applyTags(
    (selectedItem.value?.tags ?? []).filter(name => name !== deleted.name),
  )
}

const tagsModel = computed({
  get: (): TagItem[] =>
    (selectedItem.value?.tags ?? []).map((name, id) => ({ id, name })),
  set: (value: TagItem[]) => {
    if (!selectedItem.value)
      return
    const tags = [
      ...new Set(value.map(tag => tag.name.trim()).filter(Boolean)),
    ]
    updateItem(selectedItem.value.id, { tags })
  },
})

const tagSuggestions = computed<TagItem[]>(() =>
  [...new Set(items.value.flatMap(item => item.tags))].map((name, id) => ({
    id,
    name,
  })),
)

const refRows = ref<FlowRefRow[]>([])
watch(
  [() => selectedItem.value?.id, () => selectedItem.value?.description],
  async () => {
    const content = selectedItem.value?.description ?? ''
    refRows.value = await resolveFlowRefs(content)
  },
  { immediate: true },
)

function onFlush() {
  void flushPendingWrites()
}

async function onDelete() {
  const item = selectedItem.value
  if (!item)
    return

  const isConfirmed = await confirm({
    title: i18n.t('messages:confirm.deletePermanently', {
      name: item.title,
    }),
    content: i18n.t('messages:warning.noUndo'),
  })

  if (!isConfirmed)
    return

  deleteItem(item.id)
}
</script>

<template>
  <UiEmptyPlaceholder
    v-if="!selectedItem"
    :text="i18n.t('spaces.flow.noSelected')"
  />
  <div
    v-else
    class="flex h-full flex-col gap-4 overflow-y-auto p-4"
  >
    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <UiInput
          v-model="titleModel"
          :placeholder="i18n.t('spaces.flow.fieldTitle')"
          class="w-full"
          @blur="onFlush"
        />
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <FlowCompleteToggle
          :is-complete="selectedItem.isComplete"
          @toggle="toggleComplete(selectedItem.id)"
        />
        <UiStatus :state="selectedItem.isComplete ? 'done' : 'open'">
          {{
            selectedItem.isComplete
              ? i18n.t("spaces.flow.statusDone")
              : i18n.t("spaces.flow.statusOpen")
          }}
        </UiStatus>
        <Button
          variant="ghost"
          size="icon"
          :title="i18n.t('spaces.flow.delete')"
          @click="onDelete"
        >
          <Trash2 class="h-4 w-4" />
        </Button>
      </div>
    </div>

    <div class="flex flex-col gap-1">
      <UiText
        variant="caption"
        muted
      >
        {{ i18n.t("spaces.flow.fieldDescription") }}
      </UiText>
      <!-- <UiTextarea
        v-model="descriptionModel"
        :rows="16"
        :placeholder="i18n.t('spaces.flow.descriptionHint')"
        @blur="onFlush"
      /> -->
      <NotesEditor v-model:content="descriptionModel" />

      <UiText
        variant="caption"
        muted
      >
        {{ i18n.t("spaces.flow.descriptionHint") }}
      </UiText>
    </div>

    <div class="flex flex-col gap-1">
      <UiText
        variant="caption"
        muted
      >
        {{ i18n.t("spaces.flow.fieldTags") }}
      </UiText>
      <UiInputTags
        :model-value="tagsModel"
        :suggestions="tagSuggestions"
        @create-tag="onCreateTag"
        @add-tag="onAddTag"
        @delete-tag="onDeleteTag"
      />
    </div>

    <div class="flex flex-col gap-1">
      <UiText
        variant="caption"
        muted
      >
        {{ i18n.t("spaces.flow.references") }}
      </UiText>
      <FlowRefList :rows="refRows" />
    </div>

    <div class="mt-auto flex flex-wrap items-end gap-4">
      <div class="flex min-w-40 flex-1 flex-col gap-1">
        <UiText
          variant="caption"
          muted
        >
          {{ i18n.t("spaces.flow.fieldAuthor") }}
        </UiText>
        <UiInput
          v-model="authorModel"
          :placeholder="i18n.t('spaces.flow.fieldAuthor')"
          @blur="onFlush"
        />
      </div>
      <div class="flex flex-col gap-1">
        <UiText
          variant="caption"
          muted
        >
          {{ i18n.t("spaces.flow.fieldCreated") }}
        </UiText>
        <UiText
          variant="sm"
          muted
        >
          {{ formatDate(selectedItem.created) }}
        </UiText>
      </div>
      <div class="flex flex-col gap-1">
        <UiText
          variant="caption"
          muted
        >
          {{ i18n.t("spaces.flow.fieldCompleted") }}
        </UiText>
        <UiText
          variant="sm"
          muted
        >
          {{
            selectedItem.completed ? formatDate(selectedItem.completed) : "—"
          }}
        </UiText>
      </div>
    </div>
  </div>
</template>
