<script setup lang="ts">
import { useFlowItems } from '@/composables'
import { i18n } from '@/electron'

const { filteredItems, selectedId } = useFlowItems()
</script>

<template>
  <div class="flex flex-col gap-1 overflow-y-auto px-1 pb-2">
    <UiEmptyPlaceholder
      v-if="!filteredItems.length"
      :text="i18n.t('spaces.flow.noResults')"
    />
    <ul
      v-else
      class="flex flex-col gap-1"
    >
      <FlowItemRow
        v-for="item in filteredItems"
        :key="item.id"
        :item="item"
        :selected="item.id === selectedId"
      />
    </ul>
  </div>
</template>
