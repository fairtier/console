<script setup lang="ts">
// The Activity section beside one resource or one token: its newest events
// from the audit trail, with a link to the Activity page filtered the same
// way for the rest.
//
// A resource is listed by kind and slug, not uid: an edit pushed to git is
// recorded by the file it changed, which names the slug and may not know
// the uid. Given the resource's uid, the section then drops the events that
// carry another one: a slug can name an archived pipeline and the one
// re-created under it (lib/audit sameResource). A token is named by its id
// (credential_id).
//
// It never stands in the way of the page it sits on: an API without the
// trail (Unimplemented) or a caller refused it hides the section; anything
// else is one muted line with a retry.
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuditEvents } from '../../composables/useAuditEvents'
import { sameResource, type ListFilter } from '../../lib/audit'
import Icon from '../ui/Icon.vue'
import Spinner from '../ui/Spinner.vue'
import ActivityEventRow from './ActivityEventRow.vue'

const props = withDefaults(
    defineProps<{
        kind?: string
        name?: string
        /** The resource's id, which the events that carry one must match. */
        uid?: string
        credentialId?: string
        limit?: number
        /** Draw the section's own heading (off where the parent has one). */
        heading?: boolean
    }>(),
    { kind: '', name: '', uid: '', credentialId: '', limit: 5, heading: true },
)

const { t } = useI18n()
const feed = useAuditEvents({ pageSize: props.limit })
const now = ref(Date.now())

const filter = computed<ListFilter>(() => ({
    resourceKind: props.kind,
    resourceName: props.name,
    actorId: '',
    credentialId: props.credentialId,
    // Beside a resource, its changes: an agent polling it (MCP's read tools
    // record `access` events naming it) must not push them out. Beside a
    // token, everything it did, its reads included.
    categories: props.credentialId ? [] : ['change', 'system'],
    since: '',
    until: '',
}))

// The Activity page's query for "the rest" (lib/audit filterToQuery's keys).
const allQuery = computed(() => {
    const q: Record<string, string> = {}
    if (props.kind) q.kind = props.kind
    if (props.name) q.resource = props.name
    if (props.credentialId) q.credential = props.credentialId
    // The page has one type at a time; "change" is the section's main one.
    return q
})

async function load() {
    now.value = Date.now()
    const uid = props.uid
    await feed.load({ filter: filter.value, keep: uid ? (e) => sameResource(e, uid) : undefined })
}
onMounted(load)
watch([filter, () => props.uid], load)

const hidden = computed(() => feed.refusal.value === 'unserved' || feed.refusal.value === 'denied')
</script>

<template>
  <div v-if="!hidden" data-testid="activity-feed" :data-kind="kind" :data-name="name" :data-credential="credentialId">
    <div v-if="heading" class="mb-1 mt-4 flex items-center gap-2">
      <Icon name="clock" :size="13" :style="{ color: 'var(--ink-3)' }" />
      <span class="text-[11px] font-bold uppercase" style="letter-spacing: 0.04em; color: var(--ink-3)">{{ t('activityUi.sectionTitle') }}</span>
      <RouterLink
        v-if="feed.loaded.value && feed.events.value.length"
        :to="{ name: 'activity', query: allQuery }"
        data-testid="activity-feed-all"
        class="ml-auto text-[12px] font-semibold hover:underline"
        style="color: var(--accent)"
      >{{ t('activityUi.viewAll') }}</RouterLink>
    </div>

    <div v-if="feed.loading.value && !feed.loaded.value" class="flex justify-center py-3"><Spinner :size="15" /></div>
    <div v-else-if="feed.refusal.value" data-testid="activity-feed-error" class="flex items-center gap-2 py-2 text-[12.5px]" style="color: var(--ink-3)">
      {{ t(`activityUi.refusal.${feed.refusal.value}`) }}
      <button
        type="button"
        class="cursor-pointer border-none bg-transparent p-0 font-sans text-[12.5px] font-semibold"
        style="color: var(--accent)"
        @click="load"
      >{{ t('activityUi.retry') }}</button>
    </div>
    <div v-else-if="feed.events.value.length === 0" data-testid="activity-feed-empty" class="py-2 text-[12.5px]" style="color: var(--ink-3)">{{ t('activityUi.empty') }}</div>
    <div v-else>
      <ActivityEventRow
        v-for="(e, i) in feed.events.value.slice(0, limit)"
        :key="e.id"
        :event="e"
        :now="now"
        :first="i === 0"
        :show-resource="!!credentialId"
        compact
      />
      <RouterLink
        v-if="!heading"
        :to="{ name: 'activity', query: allQuery }"
        data-testid="activity-feed-all"
        class="mt-1 inline-block text-[12px] font-semibold hover:underline"
        style="color: var(--accent)"
      >{{ t('activityUi.viewAll') }}</RouterLink>
    </div>
  </div>
</template>
