<script setup lang="ts">
// Activity: the workspace's audit trail (workspace-api audit.v1
// ListAuditEvents), newest first, paged, with filters.
//
// What the list holds is the server's rule, not this page's: an
// administrator sees every event; anyone else the change and system events
// plus their own (their sign-ins' and their tokens'). A member is told so.
// A refused list is a calm state, never a broken page: an API older than the
// trail, a caller who is not a member, a member directory that could not be
// asked.
//
// The filters live in the URL (lib/audit filterToQuery), so the sections
// beside a resource or a token link here already filtered, and a reload
// keeps them. The outcome filter is the Console's own (the RPC has none):
// it matches among the pages read, and says so.
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ActivityEventRow from '../components/activity/ActivityEventRow.vue'
import Icon from '../components/ui/Icon.vue'
import Select from '../components/ui/Select.vue'
import Spinner from '../components/ui/Spinner.vue'
import { useAuditEvents } from '../composables/useAuditEvents'
import {
  CATEGORIES,
  OUTCOMES,
  RANGES,
  RESOURCE_KINDS,
  emptyFilter,
  filterFromQuery,
  filterToQuery,
  listRequest,
  type ActivityFilter,
} from '../lib/audit'
import { useRoleStore } from '../stores/role'

const PAGE_SIZE = 50

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const roleStore = useRoleStore()

const trail = useAuditEvents({ pageSize: PAGE_SIZE })
const now = ref(Date.now())

// What the controls show; applied to the URL, and from there to the list.
const form = reactive<ActivityFilter>(filterFromQuery(route.query))

const categoryOptions = computed(() => [
  { value: '', label: t('activityUi.filters.anyCategory') },
  ...CATEGORIES.map((c) => ({ value: c, label: t(`activityUi.category.${c}`) })),
])
const kindOptions = computed(() => {
  const kinds: string[] = [...RESOURCE_KINDS]
  // A kind this build does not list (a deep link, a newer API) still shows.
  if (form.kind && !kinds.includes(form.kind)) kinds.push(form.kind)
  return [
    { value: '', label: t('activityUi.filters.anyKind') },
    ...kinds.map((k) => ({ value: k, label: (RESOURCE_KINDS as readonly string[]).includes(k) ? t(`activityUi.kind.${k}`) : k })),
  ]
})
const outcomeOptions = computed(() => [
  { value: '', label: t('activityUi.filters.anyOutcome') },
  ...OUTCOMES.map((o) => ({ value: o, label: t(`activityUi.outcome.${o}`) })),
])
const rangeOptions = computed(() => RANGES.map((r) => ({ value: r, label: t(`activityUi.filters.ranges.${r}`) })))

// The URL is the one source: a filter that changes it is read by the route
// watcher below; one that does not (a blur with nothing typed) reads nothing.
function apply() {
  const query = filterToQuery(form)
  if (JSON.stringify(query) === JSON.stringify(filterToQuery(filterFromQuery(route.query)))) return
  router.replace({ query }).catch(() => {})
}

// Selects apply at once; text fields on Enter or when they lose focus.
watch(
  () => [form.category, form.kind, form.outcome, form.range, form.from, form.to],
  () => apply(),
)

function load() {
  now.value = Date.now()
  const f = filterFromQuery(route.query)
  return trail.load({ filter: listRequest(f, now.value), outcome: f.outcome })
}

watch(
  () => route.query,
  (q) => {
    if (route.name !== 'activity') return
    Object.assign(form, filterFromQuery(q))
    void load()
  },
)

onMounted(() => {
  void roleStore.ensureLoaded()
  void load()
})

const filtered = computed(() => Object.keys(filterToQuery(filterFromQuery(route.query))).length > 0)

function clearFilters() {
  Object.assign(form, emptyFilter())
  router.replace({ query: {} }).catch(() => {})
}

// A click on who, a credential or a resource in a row narrows to it.
function onFilter(field: 'actor' | 'credential' | 'resource', value: string, kind?: string) {
  if (field === 'resource') {
    form.resource = value
    if (kind) form.kind = kind
  } else {
    form[field] = value
  }
  apply()
}

const inputClass = 'h-[34px] w-full rounded-[9px] border px-2.5 text-[12.5px] text-ink outline-none focus:border-accent'
const inputStyle = 'background:var(--surface-2); border-color:var(--line)'
</script>

<template>
  <div class="mx-auto px-[34px] pb-20 pt-[34px]" style="max-width: 1120px">
    <div class="mb-[22px] flex items-start justify-between gap-4">
      <div>
        <h1 class="m-0 mb-[5px] text-[25px] font-bold tracking-[-.02em]">{{ t('activityUi.title') }}</h1>
        <div class="max-w-[720px] text-[13.5px] leading-[1.5] text-ink-2">{{ t('activityUi.intro') }}</div>
      </div>
      <button
        type="button"
        data-testid="activity-refresh"
        class="flex h-[34px] flex-none cursor-pointer items-center gap-1.5 rounded-[9px] border px-3 text-[12.5px] font-semibold text-ink-2"
        style="background: var(--surface-2); border-color: var(--line)"
        :disabled="trail.loading.value"
        @click="load"
      >
        <Spinner v-if="trail.loading.value" :size="13" />
        <Icon v-else name="refresh" :size="14" />
        {{ t('activityUi.refresh') }}
      </button>
    </div>

    <div
      v-if="roleStore.role === 'member'"
      data-testid="activity-member-note"
      class="mb-[14px] flex items-start gap-2 rounded-[12px] border px-[14px] py-[10px] text-[12.5px] leading-[1.5]"
      style="background: var(--surface-2); border-color: var(--line); color: var(--ink-2)"
    >
      <Icon name="info" :size="14" :style="{ flex: 'none', marginTop: '2px', color: 'var(--ink-3)' }" />
      {{ t('activityUi.memberNote') }}
    </div>

    <!-- filters -->
    <div
      data-testid="activity-filters"
      class="mb-[14px] grid gap-x-3 gap-y-2.5 rounded-2xl border p-[16px_18px]"
      style="background: var(--surface); border-color: var(--line); box-shadow: var(--shadow); grid-template-columns: repeat(auto-fill, minmax(180px, 1fr))"
    >
      <label class="block">
        <span class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('activityUi.filters.category') }}</span>
        <Select v-model="form.category" :options="categoryOptions" size="sm" data-testid="activity-filter-category" :aria-label="t('activityUi.filters.category')" />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('activityUi.filters.kind') }}</span>
        <Select v-model="form.kind" :options="kindOptions" size="sm" data-testid="activity-filter-kind" :aria-label="t('activityUi.filters.kind')" />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('activityUi.filters.resource') }}</span>
        <input
          v-model.trim="form.resource"
          data-testid="activity-filter-resource"
          :placeholder="t('activityUi.filters.resourcePlaceholder')"
          :class="inputClass + ' font-mono'"
          :style="inputStyle"
          @keyup.enter="apply"
          @blur="apply"
        />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('activityUi.filters.outcome') }}</span>
        <Select v-model="form.outcome" :options="outcomeOptions" size="sm" data-testid="activity-filter-outcome" :aria-label="t('activityUi.filters.outcome')" />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('activityUi.filters.actor') }}</span>
        <input
          v-model.trim="form.actor"
          data-testid="activity-filter-actor"
          :placeholder="t('activityUi.filters.actorPlaceholder')"
          :class="inputClass + ' font-mono'"
          :style="inputStyle"
          @keyup.enter="apply"
          @blur="apply"
        />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('activityUi.filters.credential') }}</span>
        <input
          v-model.trim="form.credential"
          data-testid="activity-filter-credential"
          :placeholder="t('activityUi.filters.credentialPlaceholder')"
          :class="inputClass + ' font-mono'"
          :style="inputStyle"
          @keyup.enter="apply"
          @blur="apply"
        />
      </label>
      <label class="block">
        <span class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('activityUi.filters.time') }}</span>
        <Select v-model="form.range" :options="rangeOptions" size="sm" data-testid="activity-filter-range" :aria-label="t('activityUi.filters.time')" />
      </label>
      <template v-if="form.range === 'custom'">
        <label class="block">
          <span class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('activityUi.filters.from') }}</span>
          <input v-model="form.from" type="date" data-testid="activity-filter-from" :class="inputClass" :style="inputStyle" />
        </label>
        <label class="block">
          <span class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('activityUi.filters.to') }}</span>
          <input v-model="form.to" type="date" data-testid="activity-filter-to" :class="inputClass" :style="inputStyle" />
        </label>
      </template>
      <div v-if="filtered" class="flex items-end">
        <button
          type="button"
          data-testid="activity-clear"
          class="flex h-[34px] cursor-pointer items-center gap-1.5 rounded-[9px] border-none bg-transparent px-1 text-[12.5px] font-semibold"
          style="color: var(--accent)"
          @click="clearFilters"
        >
          <Icon name="x" :size="13" />{{ t('activityUi.clearFilters') }}
        </button>
      </div>
    </div>

    <!-- list -->
    <section
      data-testid="activity-list"
      class="overflow-hidden rounded-2xl border"
      style="background: var(--surface); border-color: var(--line); box-shadow: var(--shadow)"
    >
      <div
        class="grid gap-[12px] px-[22px] py-[10px] text-[11px] font-bold uppercase"
        style="grid-template-columns: 128px minmax(0, 1.1fr) minmax(0, 1.8fr) 112px 26px; border-bottom: 1px solid var(--line); letter-spacing: 0.04em; color: var(--ink-3)"
      >
        <div>{{ t('activityUi.cols.when') }}</div>
        <div>{{ t('activityUi.cols.who') }}</div>
        <div>{{ t('activityUi.cols.what') }}</div>
        <div>{{ t('activityUi.cols.outcome') }}</div>
        <div></div>
      </div>

      <div v-if="trail.loading.value && !trail.events.value.length" class="flex justify-center py-12" style="color: var(--ink-3)">
        <Spinner :size="20" />
      </div>
      <div
        v-else-if="trail.refusal.value"
        data-testid="activity-refused"
        :data-refusal="trail.refusal.value"
        class="flex flex-col items-center gap-2.5 px-[22px] py-[46px] text-center"
        style="color: var(--ink-3)"
      >
        <Icon :name="trail.refusal.value === 'denied' ? 'lock' : 'clock'" :size="24" />
        <div class="text-[13.5px]">{{ t(`activityUi.refusal.${trail.refusal.value}`) }}</div>
        <button
          v-if="trail.refusal.value === 'unavailable' || trail.refusal.value === 'error'"
          type="button"
          data-testid="activity-retry"
          class="cursor-pointer border-none bg-transparent font-sans text-[13px] font-semibold"
          style="color: var(--accent)"
          @click="load"
        >{{ t('activityUi.retry') }}</button>
      </div>
      <div
        v-else-if="trail.events.value.length === 0"
        data-testid="activity-empty"
        class="flex flex-col items-center gap-2.5 px-[22px] py-[46px] text-center"
        style="color: var(--ink-3)"
      >
        <Icon name="clock" :size="24" />
        <div class="text-[13.5px]">{{ trail.nextPageToken.value ? t('activityUi.noneYet') : filtered ? t('activityUi.emptyFiltered') : t('activityUi.empty') }}</div>
        <button
          v-if="filtered"
          type="button"
          class="cursor-pointer border-none bg-transparent font-sans text-[13px] font-semibold"
          style="color: var(--accent)"
          @click="clearFilters"
        >{{ t('activityUi.clearFilters') }}</button>
      </div>
      <template v-else>
        <ActivityEventRow
          v-for="(e, i) in trail.events.value"
          :key="e.id"
          :event="e"
          :now="now"
          :first="i === 0"
          @filter="onFilter"
        />
      </template>
    </section>

    <div v-if="form.outcome && !trail.refusal.value" class="mt-2 text-[12px]" style="color: var(--ink-3)">{{ t('activityUi.outcomeFilterNote') }}</div>

    <div v-if="trail.nextPageToken.value && !trail.refusal.value" class="mt-[14px] flex flex-col items-center gap-1.5">
      <button
        type="button"
        data-testid="activity-load-more"
        class="flex h-[34px] cursor-pointer items-center gap-1.5 rounded-[9px] border px-4 text-[12.5px] font-semibold text-ink-2"
        style="background: var(--surface-2); border-color: var(--line)"
        :disabled="trail.loadingMore.value"
        @click="trail.loadMore"
      >
        <Spinner v-if="trail.loadingMore.value" :size="13" />{{ t('activityUi.loadMore') }}
      </button>
      <div v-if="trail.moreFailed.value" class="text-[12px]" style="color: var(--err)">{{ t('activityUi.moreFailed') }}</div>
    </div>
  </div>
</template>
