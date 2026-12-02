<script setup lang="ts">
import type { FlowStatusFilter } from '@/composables/spaces/flow/useFlowItems'
import { Button } from '@/components/ui/shadcn/button'
import { useFlowItems } from '@/composables/spaces/flow/useFlowItems'
import { i18n } from '@/electron'

const { searchQuery, statusFilter } = useFlowItems()

const filters: { id: FlowStatusFilter, label: string }[] = [
  { id: 'all', label: i18n.t('spaces.flow.filterAll') },
  { id: 'open', label: i18n.t('spaces.flow.filterOpen') },
  { id: 'done', label: i18n.t('spaces.flow.filterDone') },
]
</script>

<template>
  <div class="flex flex-col gap-2 px-1 pb-2">
    <UiInput
      v-model="searchQuery"
      :placeholder="i18n.t('spaces.flow.searchPlaceholder')"
      clearable
    />
    <div class="flex items-center gap-1">
      <Button
        v-for="filter in filters"
        :key="filter.id"
        :variant="statusFilter === filter.id ? 'secondary' : 'ghost'"
        size="sm"
        @click="statusFilter = filter.id"
      >
        {{ filter.label }}
      </Button>
    </div>
  </div>
</template>
