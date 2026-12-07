<script setup lang="ts">
import { useApp, useFlowItems, useNavigationHistory } from '@/composables'
import { i18n } from '@/electron'
import { navigateBack, navigateForward } from '@/ipc/listeners/deepLinks'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-vue-next'

const { isAppLoading } = useApp()
const { init, isCloudSyncing, createItem } = useFlowItems()
const { canGoBack, canGoForward } = useNavigationHistory()

const isHistoryVisible = computed(() => canGoBack.value || canGoForward.value)

function onBackClick() {
  void navigateBack()
}

function onForwardClick() {
  void navigateForward()
}

onMounted(async () => {
  await init()
  isAppLoading.value = false
})
</script>

<template>
  <LayoutTwoColumn
    :title="i18n.t('spaces.flow.title')"
    :show-back="false"
    left-size="1fr"
    right-size="2fr"
  >
    <template #leftHeader>
      <div class="px-1 pt-[var(--content-top-offset)]">
        <SidebarHeader
          :title="i18n.t('spaces.flow.title')"
          :section-title="i18n.t('spaces.flow.listTitle')"
        >
          <template #action>
            <div class="flex items-center gap-1">
              <template v-if="isHistoryVisible">
                <UiActionButton
                  :disabled="!canGoBack"
                  :tooltip="i18n.t('menu:history.back')"
                  shortcut="CommandOrControl+["
                  @click="onBackClick"
                >
                  <ChevronLeft class="h-4 w-4" />
                </UiActionButton>
                <UiActionButton
                  :disabled="!canGoForward"
                  :tooltip="i18n.t('menu:history.forward')"
                  shortcut="CommandOrControl+]"
                  @click="onForwardClick"
                >
                  <ChevronRight class="h-4 w-4" />
                </UiActionButton>
              </template>
              <FlowSyncButton />
              <UiActionButton
                :tooltip="i18n.t('spaces.flow.newItem')"
                :disabled="isCloudSyncing"
                @click="createItem()"
              >
                <Plus class="h-4 w-4" />
              </UiActionButton>
            </div>
          </template>
        </SidebarHeader>
      </div>
    </template>
    <template #left>
      <div class="flex h-full min-h-0 flex-col">
        <FlowFilters />
        <FlowList class="min-h-0 flex-1" />
      </div>
    </template>
    <template #right>
      <FlowDetail />
    </template>
  </LayoutTwoColumn>
</template>
