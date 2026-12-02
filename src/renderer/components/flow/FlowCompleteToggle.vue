<script setup lang="ts">
import { Checkbox } from '@/components/ui/shadcn/checkbox'
import { i18n } from '@/electron'
import { cn } from '@/utils'

interface Props {
  isComplete: boolean
}

interface Emits {
  (e: 'toggle'): void
}

defineProps<Props>()
defineEmits<Emits>()
</script>

<template>
  <Checkbox
    :model-value="isComplete"
    :aria-label="
      isComplete
        ? i18n.t('spaces.flow.reopen')
        : i18n.t('spaces.flow.markComplete')
    "
    :title="
      isComplete
        ? i18n.t('spaces.flow.reopen')
        : i18n.t('spaces.flow.markComplete')
    "
    :class="
      cn(
        'mt-0.5 size-5 rounded-full border-2 transition-colors',
        isComplete
          ? 'border-blue-500 bg-blue-500 text-white hover:border-blue-600 hover:bg-blue-600 data-[state=checked]:border-blue-500 data-[state=checked]:bg-blue-500'
          : 'border-green-500 bg-transparent hover:border-green-600 hover:bg-green-500/20 data-[state=checked]:border-green-500 data-[state=checked]:bg-green-500',
      )
    "
    @update:model-value="$emit('toggle')"
  />
</template>
