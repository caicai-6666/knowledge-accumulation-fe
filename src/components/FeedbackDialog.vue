<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { t } from '../i18n/index.js'
import FeedbackPanel from './FeedbackPanel.vue'
import OperationToast from './OperationToast.vue'
import { useOperationToast } from '../composables/useOperationToast.js'

const props = defineProps({
  open: Boolean,
  pageContext: { type: Object, default: () => ({ pageUrl: '/', pageTitle: '' }) },
  feedbackUnreadCount: { type: Number, default: 0 },
})
const emit = defineEmits(['close', 'unread-count-change', 'authentication-expired'])

const dialog = ref(null)
const feedbackPanelRef = ref(null)
const feedbackTotal = ref(0)
const feedbackLoading = ref(false)
const { message: toastMessage, tone: toastTone, revision: toastRevision, show: showToast } = useOperationToast(() => props.open)

function handleFeedbackToast(payload) {
  if (payload?.message) showToast(payload.message, payload.tone)
}

const refreshSpinning = ref(false)
const motionPreference = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null

watch(feedbackLoading, busy => {
  if (busy) refreshSpinning.value = !motionPreference?.matches
}, { flush: 'sync' })

function finishRefreshTurn() {
  if (!feedbackLoading.value) refreshSpinning.value = false
}

function onMotionPreferenceChange(event) {
  if (event.matches) refreshSpinning.value = false
}

if (motionPreference?.addEventListener) motionPreference.addEventListener('change', onMotionPreferenceChange)
else motionPreference?.addListener?.(onMotionPreferenceChange)

async function refresh() {
  await feedbackPanelRef.value?.refresh()
}

function requestClose() {
  if (feedbackPanelRef.value?.closeOverlay?.()) return
  if (feedbackPanelRef.value?.isSubmitting?.()) return
  emit('close')
}

function handleNativeClose() {
  if (props.open) emit('close')
}

watch(() => props.open, async open => {
  if (open) {
    await nextTick()
    if (!props.open || !dialog.value?.isConnected) return
    if (!dialog.value.open) dialog.value.showModal()
  } else {
    refreshSpinning.value = false
    if (dialog.value?.open) dialog.value.close()
  }
}, { flush: 'post', immediate: true })

onBeforeUnmount(() => {
  if (dialog.value?.open) dialog.value.close()
  if (motionPreference?.removeEventListener) motionPreference.removeEventListener('change', onMotionPreferenceChange)
  else motionPreference?.removeListener?.(onMotionPreferenceChange)
})
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="feedback-dialog"
      aria-labelledby="feedback-dialog-title"
      @keydown.stop
      @close="handleNativeClose"
      @cancel.self.prevent="requestClose"
      @click.self="requestClose"
    >
      <div class="feedback-dialog__shell">
        <OperationToast :message="open ? toastMessage : ''" :tone="toastTone" :revision="toastRevision" embedded />
        <header class="feedback-dialog__header">
          <div class="feedback-dialog__title-row">
            <h2 id="feedback-dialog-title">
              {{ t('意见反馈') }}
              <span class="feedback-dialog__count" aria-live="polite" aria-atomic="true">
                <Transition name="feedback-dialog-count" mode="out-in" appear>
                  <small v-if="open && (feedbackTotal || !feedbackLoading)" :key="feedbackTotal">{{ t('{value0} 条', { value0: feedbackTotal }) }}</small>
                </Transition>
              </span>
            </h2>
            <span v-if="feedbackUnreadCount > 0" class="feedback-dialog__unread-badge" aria-hidden="true">
              {{ feedbackUnreadCount > 99 ? '99+' : feedbackUnreadCount }}
            </span>
          </div>

          <div class="feedback-dialog__actions">
            <button
              type="button"
              :disabled="feedbackLoading || refreshSpinning"
              :aria-busy="feedbackLoading"
              :aria-label="t('刷新意见反馈')"
              :title="feedbackLoading ? t('正在刷新') : t('刷新意见反馈')"
              @click="refresh"
            >
              <svg viewBox="0 0 24 24" :class="{ 'is-spinning': refreshSpinning }" aria-hidden="true" @animationiteration="finishRefreshTurn">
                <path d="M19.5 14.7A8 8 0 1 1 18.1 6.9L20 9M20 4.5V9h-4.5" />
              </svg>
            </button>
            <button type="button" :aria-label="t('关闭意见反馈')" :title="t('关闭意见反馈')" @click="requestClose">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
          </div>
        </header>

        <FeedbackPanel
          ref="feedbackPanelRef"
          :open="open"
          :active="open"
          :page-context="pageContext"
          @unread-count-change="emit('unread-count-change', $event)"
          @total-change="feedbackTotal = $event"
          @loading-change="feedbackLoading = $event"
          @toast="handleFeedbackToast"
          @authentication-expired="emit('authentication-expired')"
        />
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.feedback-dialog { width: min(1080px, calc(100vw - 48px)); max-width: none; max-height: none; height: min(780px, calc(100dvh - 64px)); padding: 0; border: 1px solid #ffffffc9; border-radius: 24px; color: #314b3d; background: #f4f8f5; box-shadow: 0 32px 100px #142b3455; overflow: hidden; }
.feedback-dialog:not([open]) { display: none; }
.feedback-dialog::backdrop { background: #10251d66; backdrop-filter: blur(8px); }
.feedback-dialog__shell { position: relative; height: 100%; display: flex; flex-direction: column; min-height: 0; }
.feedback-dialog__header { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 23px 28px; border-bottom: 1px solid #526c5d1a; background: linear-gradient(130deg, #fff, #eaf2ed); -webkit-user-select: none; user-select: none; }
.feedback-dialog__title-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.feedback-dialog h2 { margin: 0; font-size: 21px; font-weight: 600; color: #314b3d; }
.feedback-dialog__count { display: inline-grid; min-width: 4ch; margin-left: 8px; vertical-align: baseline; font-size: 12px; font-weight: 400; }
.feedback-dialog__count small { grid-area: 1 / 1; color: #85968b; font-size: inherit; font-weight: inherit; font-variant-numeric: tabular-nums; white-space: nowrap; }
.feedback-dialog__unread-badge { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: #d44d57; color: #fff; font-size: 10px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }
.feedback-dialog-count-enter-active { transition: opacity .48s ease; }
.feedback-dialog-count-leave-active { transition: opacity .22s ease; }
.feedback-dialog-count-enter-from, .feedback-dialog-count-leave-to { opacity: 0; }
.feedback-dialog button { cursor: pointer; font: inherit; }
.feedback-dialog button:disabled { cursor: default; opacity: .5; }
.feedback-dialog button:focus-visible { outline: 2px solid #608a73; outline-offset: 3px; }
.feedback-dialog__actions { display: flex; align-items: center; flex: none; gap: 12px; margin-left: auto; }
.feedback-dialog__actions button {
  display: grid;
  place-items: center;
  flex: none;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #fff;
  color: #597563;
  line-height: 1;
  box-shadow: 0 2px 5px #253b3010, 0 5px 14px #253b3012;
  transition: box-shadow .2s, color .2s, background .2s, transform .2s;
}
.feedback-dialog__actions button:disabled { opacity: .7; }
.feedback-dialog__actions svg { display: block; width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; transform-origin: center; }
.is-spinning { animation: feedback-dialog-spin .8s linear infinite; }
@keyframes feedback-dialog-spin { to { transform: rotate(360deg); } }

@media (hover: hover) {
  .feedback-dialog__actions button:hover:not(:disabled) { color: #355442; background: #fafffc; box-shadow: 0 3px 7px #253b3014, 0 7px 18px #253b3018; }
}

@media (max-width: 700px) {
  .feedback-dialog { width: calc(100vw - 20px); height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)); border-radius: 16px; }
  .feedback-dialog__header { padding: 18px; }
}

@media (prefers-reduced-motion: reduce) {
  .is-spinning { animation: none; }
  .feedback-dialog__actions button, .feedback-dialog-count-enter-active, .feedback-dialog-count-leave-active { transition: none; }
}
</style>
