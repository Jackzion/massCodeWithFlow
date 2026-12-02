<script setup lang="ts">
import type { FlowItem } from '~/main/store/types'
import { useFlowItems } from '@/composables'
import { useDateFormat } from '@/composables/useDateFormat'
import { cn } from '@/utils'

interface Props {
  item: FlowItem
  selected: boolean
}

defineProps<Props>()
const { selectItem, toggleComplete } = useFlowItems()
const { formatDate } = useDateFormat()
</script>

<template>
  <li
    class="flex items-start gap-3 rounded-md px-2 py-2 transition-colors"
    :class="cn(selected ? 'bg-accent' : 'hover:bg-accent/50')"
  >
    <FlowCompleteToggle
      :is-complete="item.isComplete"
      @toggle="toggleComplete(item.id)"
    />
    <button
      type="button"
      class="min-w-0 flex-1 text-left"
      @click="selectItem(item.id)"
    >
      <UiText
        weight="medium"
        class="block truncate"
        :class="cn(item.isComplete && 'line-through opacity-60')"
      >
        {{ item.title }}
      </UiText>
      <div class="mt-1 flex items-center gap-2">
        <UiText
          variant="caption"
          muted
          class="truncate"
        >
          {{ item.author || "—" }} · {{ formatDate(item.created) }}
        </UiText>
      </div>
    </button>
  </li>
</template>
