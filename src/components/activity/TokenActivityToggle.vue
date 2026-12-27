<script setup lang="ts">
// The clock button on a token's row that shows its audit-trail events under
// it. The model is the token whose events are open ('' for none), so one
// list opens at a time.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '../ui/Icon.vue'

const props = defineProps<{ tokenId: string }>()
const model = defineModel<string>({ required: true })
const { t } = useI18n()
const open = computed(() => model.value === props.tokenId)
</script>

<template>
  <button
    type="button"
    data-testid="token-activity-toggle"
    class="flex h-[30px] w-[30px] flex-none cursor-pointer items-center justify-center rounded-lg bg-transparent"
    :style="{ border: `1px solid ${open ? 'var(--accent)' : 'var(--line)'}`, color: open ? 'var(--accent)' : 'var(--ink-2)' }"
    :aria-expanded="open"
    :title="open ? t('activityUi.hide') : t('activityUi.show')"
    :aria-label="open ? t('activityUi.hide') : t('activityUi.show')"
    @click="model = open ? '' : tokenId"
  >
    <Icon name="clock" :size="14" />
  </button>
</template>
