<script setup lang="ts">
import { Button } from '@/components/ui/shadcn/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/shadcn/popover'
import { useFlowItems, useSonner } from '@/composables'
import { i18n, store } from '@/electron'
import { RefreshCw, Settings2 } from 'lucide-vue-next'

const { syncFromRemote, isSyncing } = useFlowItems()
const { sonner } = useSonner()

const urlDraft = ref(store.preferences.get<string>('flow.syncUrl') ?? '')

function saveUrl() {
  store.preferences.set('flow.syncUrl', urlDraft.value.trim())
  sonner({
    message: i18n.t('spaces.flow.syncUrlSaved'),
    type: 'success',
  })
}

async function onSync() {
  if (!urlDraft.value.trim()) {
    sonner({
      message: i18n.t('spaces.flow.syncNoUrl'),
      type: 'warning',
    })
    return
  }

  try {
    const result = await syncFromRemote()
    sonner({
      message: i18n.t('spaces.flow.syncResult', {
        created: result.created,
        updated: result.updated,
        skipped: result.skipped,
      }),
      type: 'success',
    })
  }
  catch (error) {
    console.error(error)
    sonner({
      message: i18n.t('spaces.flow.syncFailed'),
      type: 'error',
    })
  }
}
</script>

<template>
  <div class="flex items-center gap-1">
    <UiActionButton
      :tooltip="i18n.t('spaces.flow.sync')"
      :disabled="isSyncing"
      @click="onSync"
    >
      <RefreshCw
        class="h-4 w-4"
        :class="isSyncing && 'animate-spin'"
      />
    </UiActionButton>
    <Popover>
      <PopoverTrigger as-child>
        <UiActionButton :tooltip="i18n.t('spaces.flow.syncSettings')">
          <Settings2 class="h-4 w-4" />
        </UiActionButton>
      </PopoverTrigger>
      <PopoverContent class="w-80">
        <div class="flex flex-col gap-2">
          <UiText
            variant="caption"
            muted
          >
            {{ i18n.t("spaces.flow.syncUrl") }}
          </UiText>
          <UiInput
            v-model="urlDraft"
            :placeholder="i18n.t('spaces.flow.syncUrlPlaceholder')"
          />
          <Button
            size="sm"
            @click="saveUrl"
          >
            {{ i18n.t("button.save") }}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  </div>
</template>
