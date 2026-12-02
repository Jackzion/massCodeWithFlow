<script setup lang="ts">
import type { Component } from 'vue'
import type { FlowRefRow } from './refs'
import { i18n } from '@/electron'
import { openInternalTarget } from '@/ipc/listeners/deepLinks'
import { Code2, Notebook, Send } from 'lucide-vue-next'

interface Props {
  rows: FlowRefRow[]
}

defineProps<Props>()

const typeIcons: Record<string, Component> = {
  'snippet': Code2,
  'note': Notebook,
  'http-request': Send,
}

function onOpen(row: FlowRefRow) {
  if (row.target)
    void openInternalTarget(row.target)
}
</script>

<template>
  <div
    v-if="rows.length"
    class="flex flex-col gap-1"
  >
    <button
      v-for="row in rows"
      :key="row.key"
      type="button"
      class="hover:bg-accent flex items-center gap-2 rounded-md px-2 py-1 text-left transition-colors"
      :class="
        row.status === 'linked' ? 'cursor-pointer' : 'cursor-default opacity-60'
      "
      :disabled="row.status !== 'linked'"
      @click="onOpen(row)"
    >
      <component
        :is="typeIcons[row.type ?? '']"
        v-if="row.status === 'linked'"
        class="text-muted-foreground h-3.5 w-3.5 shrink-0"
      />
      <UiText
        variant="sm"
        :muted="row.status !== 'linked'"
        class="truncate"
      >
        {{ row.name }}
      </UiText>
    </button>
  </div>
  <UiText
    v-else
    variant="sm"
    muted
  >
    {{ i18n.t("spaces.flow.referencesEmpty") }}
  </UiText>
</template>
