<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter, useRoute } from 'vue-router'
import { pipelineClient } from '../api'
import { errorMessage, versionConflict } from '../api/errors'
import type { Pipeline, PipelineRun } from '../api/gen/pipeline_pb.js'
import Icon from '../components/ui/Icon.vue'
import StatusChip from '../components/ui/StatusChip.vue'
import Spinner from '../components/ui/Spinner.vue'
import Segmented from '../components/ui/Segmented.vue'
import DemoProjectCard from '../components/DemoProjectCard.vue'
import { useToast } from '../composables/useToast'
import { useConfirm } from '../composables/useConfirm'
import { useCronText } from '../composables/useCronText'
import { useExplain } from '../composables/useExplain'
import { parseConfigObject } from '../lib/pipelineConfig'
import { runWarningText, runWarningsTitle } from '../lib/runWarnings'
import { sourceFor } from '../lib/pipelineSources'
import ExplainPanel from '../components/ExplainPanel.vue'
import DriftNotice from '../components/DriftNotice.vue'
import ActivityFeed from '../components/activity/ActivityFeed.vue'
import { definitionPath, hasDependants, hasDrift, type Dependants } from '../lib/drift'
import { loadDependants, useInUse } from '../composables/useDependants'
import { Code, ConnectError } from '@connectrpc/connect'
import { useRoleStore } from '../stores/role'
import { useLinkedRun } from '../composables/useLinkedRun'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const toast = useToast()
const { confirm } = useConfirm()
const inUse = useInUse()
// Purging is for workspace administrators (workspace-api refuses anyone else).
// Offered unless the workspace said this person is not one: see stores/role.
const roleStore = useRoleStore()
const canPurge = computed(() => roleStore.role !== 'member')

const pipelines = ref<Pipeline[]>([])
const loading = ref(false)
// Deleted pipelines are archived, not removed: their run history stays and
// they can be listed apart, read, and purged for good by an administrator.
const showArchived = ref(false)
const openMenuId = ref<string | null>(null)

// Expanded pipeline's run history. Runs are loaded lazily on expand from
// getPipeline().recentRuns — the failing run's full error lives in run.errorMessage.
const expandedId = ref<string | null>(null)
const runs = ref<PipelineRun[]>([])
const runsLoading = ref(false)
// What still uses the expanded pipeline, read only when its deletion from git
// is held (deletion_pending), to say what it waits for.
const expandedDependants = ref<Dependants | null>(null)

function pipelinePath(p: Pipeline): string {
  return definitionPath('pipeline', p.slug) || p.displayName || p.name
}

// AI "Explain" on a failed run: the server assembles the context from its
// own rows by id — only ids leave the browser.
const { open: explainOpen, loading: explaining, result: explainResult, explain, close: closeExplain } = useExplain()
const explainingRunId = ref('')

async function explainRun(pipelineId: string, runId: string) {
  explainingRunId.value = runId
  try {
    await explain({ case: 'pipelineRun', value: { pipelineId, runId } })
  } finally {
    explainingRunId.value = ''
  }
}
// Menu is teleported to <body> so it escapes the table card's overflow:hidden
// clip; position is computed from the trigger button on open.
const MENU_WIDTH = 172
const menuPos = ref<{ top: number; left: number }>({ top: 0, left: 0 })

// silent skips the full-section loading state — used by the demo card's
// background poll so a refresh every few seconds doesn't flash the list.
// Only the latest request lands: switching lists while one is in flight
// must not show the other list's answer.
let listSeq = 0
async function loadPipelines(silent = false) {
  const seq = ++listSeq
  if (!silent) loading.value = true
  try {
    const resp = await pipelineClient.listPipelines({ archived: showArchived.value })
    if (seq === listSeq) pipelines.value = resp.pipelines
  } finally {
    if (seq === listSeq) loading.value = false
  }
}

// --- Source-type presentation (abbr / colours), from the shared registry:
// the same module the wizard reads, so a new source type is one file and both
// views follow. An unknown type still renders — a neutral badge abbreviated
// from the type itself, and the raw type as its label.
function sourceMeta(type: string) {
  return sourceFor(type).badge
}
// The label reads the config too, so a duckdb pipeline says what it actually
// reads — "MySQL", "Google Drive file" — rather than naming the extension
// mechanism it happens to travel through. The badge stays DDB either way:
// that IS the shared thing about them.
function sourceLabel(type: string, sourceConfig: string): string {
  const { labelKey } = sourceFor(type, parseConfigObject(sourceConfig))
  return labelKey ? t(labelKey) : type
}

// --- Relative-time formatter for the last-run column. Best-effort buckets
// (seconds → days); falls back to empty string on an unparseable timestamp.
function formatRelative(iso: string): string {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const sec = Math.round((Date.now() - then) / 1000)
  const min = Math.round(sec / 60)
  const hr = Math.round(min / 60)
  const day = Math.round(hr / 24)
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  if (Math.abs(sec) < 60) return rtf.format(-sec, 'second')
  if (Math.abs(min) < 60) return rtf.format(-min, 'minute')
  if (Math.abs(hr) < 24) return rtf.format(-hr, 'hour')
  return rtf.format(-day, 'day')
}

// --- Cron rendering (src/lib/cron.ts): a short label in the cell, the full
// sentence (or the validation problem) as its tooltip.
const cronText = useCronText()
function humanizeSchedule(cron: string): string {
  return cronText.summarize(cron) || t('pipelinesUi.manualOnly')
}
function scheduleTooltip(cron: string): string {
  return cronText.error(cron) || cronText.describe(cron) || cron.trim()
}

function toggleMenu(id: string, event: MouseEvent) {
  if (openMenuId.value === id) {
    openMenuId.value = null
    return
  }
  const btn = (event.currentTarget as HTMLElement).getBoundingClientRect()
  // Right-align the menu under the trigger, clamped to the viewport.
  const left = Math.max(8, Math.min(btn.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8))
  menuPos.value = { top: btn.bottom + 4, left }
  openMenuId.value = id
}
function closeMenus() {
  openMenuId.value = null
}

// Toggle a pipeline's run-history row, loading its recent runs on open.
// The URL names the open row (?pipeline=<id>), so a deep link to the row that is
// already open is a no-op and one to another row is a query change. A run
// named with it (&run=<id>, a workflow step's link) belongs to that row only.
function syncQuery(id: string | null) {
  if ((route.query.pipeline ?? null) === id) return
  const query = { ...route.query }
  if (id) query.pipeline = id
  else delete query.pipeline
  delete query.run
  router.replace({ query }).catch(() => {})
}

// The run the URL names (&run=<id>): highlighted in the open row's runs, and
// fetched by id when it is older than the recent runs GetPipeline serves.
const linkedRunId = computed(() => (typeof route.query.run === 'string' ? route.query.run : ''))
const linkedRun = useLinkedRun<PipelineRun>({
  runId: () => linkedRunId.value,
  fetch: async (id) => (await pipelineClient.getPipelineRun({ id })).run,
  belongsTo: (run, pipelineId) => run.pipelineId === pipelineId,
  notFoundText: () => t('pipelinesUi.runs.linkedNotFound'),
  failedText: () => t('pipelinesUi.toast.loadRunsFailed'),
})
async function showLinkedRun(id: string) {
  const placed = await linkedRun.place(() => runs.value, id)
  if (expandedId.value !== id) return
  runs.value = placed
  await linkedRun.reveal()
}

// Opens the row the URL names: on mount, and when a notification (or a
// workflow step link) is followed while this page is already open — same
// route, new query, so the component is reused and onMounted does not run.
function openFromQuery() {
  const target = route.query.pipeline
  if (typeof target !== 'string' || !target) return
  if (expandedId.value !== target) void toggleExpand(target)
  // Another run of the row already open: no reload, just that run.
  else if (!runsLoading.value) void showLinkedRun(target)
}
// Two sources, compared one by one: only these keys reopen anything.
watch([() => route.query.pipeline, () => route.query.run], openFromQuery)

// A live pipeline waiting for a connection its file names. An archived one
// keeps the name of a connection deleted under it, but it does not run, so
// there is nothing to tell.
function needsConnection(p: { unresolvedConnection: string; archivedAt: string }): boolean {
  return !!p.unresolvedConnection && !p.archivedAt
}

async function toggleExpand(id: string) {
  if (expandedId.value === id) {
    expandedId.value = null
    syncQuery(null)
    return
  }
  expandedId.value = id
  syncQuery(id)
  runs.value = []
  expandedDependants.value = null
  runsLoading.value = true
  try {
    const resp = await pipelineClient.getPipeline({ id })
    if (expandedId.value !== id) return
    runs.value = resp.recentRuns
    void showLinkedRun(id)
    if (resp.pipeline?.deletionPending && resp.pipeline.deletionRefused) {
      void loadDependants({ kind: 'pipeline', id }).then((d) => {
        if (expandedId.value === id) expandedDependants.value = d
      })
    }
    // A link to a pipeline in the other list (a deleted one's failed-run
    // notification, a live one's from the Deleted list) shows that list.
    const archived = !!resp.pipeline?.archivedAt
    if (archived !== showArchived.value) {
      showArchived.value = archived
      void loadPipelines()
    }
  } catch (err) {
    if (expandedId.value === id) toast.error(errorMessage(err, t('pipelinesUi.toast.loadRunsFailed')))
  } finally {
    // A superseded request (another row opened meanwhile) leaves the
    // spinner to the one that is still loading.
    if (expandedId.value === id) runsLoading.value = false
  }
}

function onDocClick() {
  closeMenus()
}
onMounted(() => {
  document.addEventListener('click', onDocClick)
  // A fixed-positioned menu would detach visually from its row on scroll, so
  // close it instead (capture to catch the scroll container too).
  window.addEventListener('scroll', closeMenus, true)
  window.addEventListener('resize', closeMenus)
  loadPipelines()
  void roleStore.ensureLoaded()
  // Deep-link from a failed-run notification (/pipelines?pipeline=<id>) opens
  // that pipeline's run history straight on the error.
  openFromQuery()
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  window.removeEventListener('scroll', closeMenus, true)
  window.removeEventListener('resize', closeMenus)
})

async function runNow(id: string) {
  closeMenus()
  try {
    await pipelineClient.triggerPipeline({ id })
    toast.success(t('pipelinesUi.toast.triggered'))
  } catch (err) {
    toast.error(errorMessage(err, t('pipelinesUi.toast.triggerFailed')))
  }
}

// The flag alone, against the version listed: an update would resend the
// whole definition, and with it a name stored before a rule that now refuses
// it. A workspace-api older than SetPipelineEnabled (0.88.0, also after a
// rollback across it) answers Unimplemented: then the full update, from the
// stored pipeline as GetPipeline reads it.
async function setPipelineEnabled(p: Pipeline, enabled: boolean) {
  try {
    await pipelineClient.setPipelineEnabled({ id: p.id, expectedVersion: p.version, enabled })
    return
  } catch (err) {
    if (!(err instanceof ConnectError && err.code === Code.Unimplemented)) throw err
  }
  const stored = (await pipelineClient.getPipeline({ id: p.id })).pipeline
  if (!stored) throw new ConnectError('pipeline not found', Code.NotFound)
  // The list's version, not the one just read: a change made after the list
  // was shown is refused rather than switched over unseen.
  // Empty source_credentials keeps the stored ones.
  await pipelineClient.updatePipeline({
    id: p.id,
    expectedVersion: p.version,
    name: stored.displayName || stored.name,
    displayName: stored.displayName || stored.name,
    slug: stored.slug,
    sourceType: stored.sourceType,
    sourceConfig: stored.sourceConfig,
    sourceCredentials: '',
    datasetName: stored.datasetName,
    schedule: stored.schedule,
    writeDisposition: stored.writeDisposition,
    mergeStrategy: stored.mergeStrategy,
    enabled,
  })
}

async function toggleEnabled(p: Pipeline) {
  closeMenus()
  const enabled = !p.enabled
  try {
    await setPipelineEnabled(p, enabled)
  } catch (err) {
    // Changed meanwhile: show it as it is now, to decide again.
    if (versionConflict(err)) loadPipelines(true).catch(() => {})
    toast.error(errorMessage(err, t('pipelinesUi.toast.enableFailed')))
    return
  }
  toast.success(enabled ? t('pipelinesUi.toast.enabled') : t('pipelinesUi.toast.paused'))
  // Saved: a failed reload must not say otherwise.
  loadPipelines(true).catch(() => {})
}

// A paused pipeline keeps its schedule, which does not fire meanwhile.
function pausedSchedule(p: Pipeline): boolean {
  return !p.archivedAt && !p.enabled && !!p.schedule.trim()
}

function editPipeline(id: string) {
  closeMenus()
  router.push({ name: 'pipeline-new', query: { id } })
}

type ListShown = 'live' | 'archived'
const listOptions = computed<{ value: ListShown; label: string }[]>(() => [
  { value: 'live', label: t('pipelinesUi.filter.live') },
  { value: 'archived', label: t('pipelinesUi.filter.archived') },
])
const listShown = computed<ListShown>({
  get: () => (showArchived.value ? 'archived' : 'live'),
  set: (v) => {
    if ((v === 'archived') === showArchived.value) return
    showArchived.value = v === 'archived'
    expandedId.value = null
    syncQuery(null)
    void loadPipelines()
  },
})

async function purgePipeline(p: Pipeline) {
  const id = p.id
  closeMenus()
  const ok = await confirm({
    title: t('pipelinesUi.purgeConfirm.title'),
    body: t('pipelinesUi.purgeConfirm.body'),
    confirmLabel: t('pipelinesUi.purgeConfirm.confirm'),
    danger: true,
  })
  if (!ok) return
  try {
    await pipelineClient.purgePipeline({ id, expectedVersion: p.version })
    await loadPipelines()
    toast.success(t('pipelinesUi.toast.purged'))
  } catch (err) {
    // Changed meanwhile: show it as it is now, to decide again.
    if (versionConflict(err)) loadPipelines(true).catch(() => {})
    toast.error(errorMessage(err, t('pipelinesUi.toast.purgeFailed')))
  }
}

async function deletePipeline(p: Pipeline) {
  closeMenus()
  const id = p.id
  const name = p.displayName || p.name
  // The server refuses to delete a pipeline a workflow or a transformation
  // trigger still names. Say so before asking, naming them, rather than after.
  const before = await loadDependants({ kind: 'pipeline', id })
  if (before && hasDependants(before)) {
    await confirm({
      title: t('driftUi.inUse.title'),
      body: inUse.refusal('pipeline', name, before),
      confirmLabel: t('driftUi.inUse.ok'),
      danger: false,
      notice: true,
    })
    return
  }
  const ok = await confirm({
    title: t('pipelinesUi.deleteConfirm.title'),
    body: t('pipelinesUi.deleteConfirm.body'),
    confirmLabel: t('pipelinesUi.deleteConfirm.confirm'),
    danger: true,
  })
  if (!ok) return
  try {
    await pipelineClient.deletePipeline({ id, expectedVersion: p.version })
    await loadPipelines()
    toast.success(t('pipelinesUi.toast.deleted'))
  } catch (err) {
    if (versionConflict(err)) loadPipelines(true).catch(() => {})
    // Something started using it meanwhile: name what, in the UI's language
    // (the refusal's InUse detail names them; its sentence is English).
    if (err instanceof ConnectError && err.code === Code.FailedPrecondition) {
      const text = inUse.refusedDelete('pipeline', name, err)
      toast.error(text ?? errorMessage(err, t('pipelinesUi.toast.deleteFailed')))
      return
    }
    toast.error(errorMessage(err, t('pipelinesUi.toast.deleteFailed')))
  }
}
</script>

<template>
  <div style="max-width:1080px; margin:0 auto; padding:34px 34px 80px;">
    <div style="display:flex; align-items:flex-end; justify-content:space-between; gap:20px; margin-bottom:22px;">
      <div>
        <h1 style="margin:0 0 5px; font-size:25px; font-weight:700; letter-spacing:-.02em;">{{ t('pipelinesUi.heading') }}</h1>
        <div style="font-size:13.5px; color:var(--ink-2);">{{ t('pipelinesUi.subtitle') }}</div>
      </div>
      <div style="display:flex; align-items:center; gap:12px; flex:none;">
      <Segmented v-model="listShown" :options="listOptions" :aria-label="t('pipelinesUi.filter.label')" data-testid="pipelines-filter" />
      <button
        v-if="!loading && pipelines.length > 0 && !showArchived"
        @click="router.push({ name: 'pipeline-new' })"
        style="display:flex; align-items:center; gap:8px; height:40px; padding:0 16px; border:none; border-radius:11px; background:var(--accent); color:var(--accent-ink); font-family:inherit; font-size:14px; font-weight:600; cursor:pointer; box-shadow:var(--shadow); flex:none;"
      >
        <Icon name="plus" :size="16" />{{ t('pipelinesUi.new') }}
      </button>
      </div>
    </div>

    <!-- Starter demo (Load when empty / Remove when loaded) -->
    <DemoProjectCard v-if="!loading && !showArchived" :workspace-empty="pipelines.length === 0" @changed="() => loadPipelines(true)" />

    <!-- Loading -->
    <div v-if="loading" style="display:flex; align-items:center; justify-content:center; padding:60px 0;">
      <Spinner />
    </div>

    <!-- No archived pipelines -->
    <div
      v-else-if="pipelines.length === 0 && showArchived"
      data-testid="pipelines-archived-empty"
      style="background:var(--surface); border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow); padding:36px 34px; text-align:center; font-size:13.5px; color:var(--ink-2);"
    >{{ t('pipelinesUi.archived.empty') }}</div>

    <!-- Empty state -->
    <div
      v-else-if="pipelines.length === 0"
      style="background:var(--surface); border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow); padding:48px 34px; text-align:center;"
    >
      <div style="width:48px; height:48px; margin:0 auto 16px; border-radius:13px; background:var(--accent-soft); color:var(--accent-soft-ink); display:flex; align-items:center; justify-content:center;">
        <Icon name="pipelines" :size="24" />
      </div>
      <h2 style="margin:0 0 6px; font-size:18px; font-weight:700; letter-spacing:-.01em;">{{ t('pipelinesUi.empty.title') }}</h2>
      <div style="font-size:13.5px; color:var(--ink-2); max-width:420px; margin:0 auto 22px; line-height:1.55;">{{ t('pipelinesUi.empty.body') }}</div>
      <button
        @click="router.push({ name: 'pipeline-new' })"
        style="display:inline-flex; align-items:center; gap:8px; height:42px; padding:0 20px; border:none; border-radius:11px; background:var(--accent); color:var(--accent-ink); font-family:inherit; font-size:14px; font-weight:600; cursor:pointer; box-shadow:var(--shadow);"
      >
        <Icon name="plus" :size="16" />{{ t('pipelinesUi.empty.cta') }}
      </button>
    </div>

    <!-- Pipeline table -->
    <div
      v-else
      style="background:var(--surface); border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow); overflow:hidden;"
    >
      <div style="display:grid; grid-template-columns:1.7fr 1fr 1.1fr .9fr 1fr 40px; gap:14px; padding:11px 20px; border-bottom:1px solid var(--line); font-size:11.5px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; color:var(--ink-3);">
        <div>{{ t('pipelinesUi.cols.pipeline') }}</div>
        <div>{{ t('pipelinesUi.cols.dataset') }}</div>
        <div>{{ t('pipelinesUi.cols.schedule') }}</div>
        <div>{{ t('pipelinesUi.cols.state') }}</div>
        <div>{{ t('pipelinesUi.cols.lastRun') }}</div>
        <div></div>
      </div>

      <template v-for="p in pipelines" :key="p.id">
      <div
        style="display:grid; grid-template-columns:1.7fr 1fr 1.1fr .9fr 1fr 40px; gap:14px; align-items:center; padding:14px 20px; border-top:1px solid var(--line-2); cursor:pointer;"
        @click="toggleExpand(p.id)"
      >
        <!-- Pipeline (icon + name + source) -->
        <div style="display:flex; align-items:center; gap:11px; min-width:0;">
          <div
            style="width:32px; height:32px; border-radius:9px; border:1px solid var(--line); display:flex; align-items:center; justify-content:center; flex:none; font-size:10px; font-weight:700; letter-spacing:.03em;"
            :style="{ background: sourceMeta(p.sourceType).bg, color: sourceMeta(p.sourceType).fg }"
          >{{ sourceMeta(p.sourceType).abbr }}</div>
          <div style="min-width:0;">
            <div style="font-weight:600; font-size:14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{{ p.displayName || p.name }}</div>
            <div style="font-size:11.5px; color:var(--ink-3); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
              {{ sourceLabel(p.sourceType, p.sourceConfig) }}<template v-if="p.slug"> · <span :title="`pipelines/${p.slug}.yaml`" style="font-family:'JetBrains Mono',monospace;">{{ p.slug }}</span></template>
            </div>
            <div v-if="hasDrift(p) || needsConnection(p)" style="display:flex; flex-wrap:wrap; gap:5px; margin-top:4px;">
            <DriftNotice v-if="hasDrift(p)" :item="p" kind="pipeline" :path="pipelinePath(p)" variant="badge" />
            <span
              v-if="needsConnection(p)"
              data-testid="needs-connection-badge"
              :title="t('pipelinesUi.needsConnection.title', { name: p.unresolvedConnection })"
              style="display:inline-flex; align-items:center; gap:4px; padding:1px 7px; border-radius:20px; background:var(--warn-soft); color:var(--warn-ink); font-size:11px; font-weight:700; white-space:nowrap;"
            ><Icon name="danger" :size="11" />{{ t('pipelinesUi.needsConnection.badge') }}</span>
            </div>
          </div>
        </div>

        <!-- Dataset -->
        <div style="font-family:'JetBrains Mono',monospace; font-size:12.5px; color:var(--ink-2); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">{{ p.datasetName }}</div>

        <!-- Schedule -->
        <div
          :title="p.archivedAt ? undefined : pausedSchedule(p) ? `${t('pipelinesUi.pausedSchedule')} ${scheduleTooltip(p.schedule)}` : scheduleTooltip(p.schedule)"
          :data-paused="pausedSchedule(p) || undefined"
          data-testid="pipeline-schedule"
          style="font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"
          :style="pausedSchedule(p) ? { color: 'var(--ink-3)', textDecoration: 'line-through' } : { color: 'var(--ink-2)' }"
        >{{ p.archivedAt ? '—' : humanizeSchedule(p.schedule) }}</div>

        <!-- State (enabled, or when it was deleted) -->
        <div v-if="p.archivedAt" :title="new Date(p.archivedAt).toLocaleString()" data-testid="pipeline-archived-at">
          <StatusChip status="off" :label="t('pipelinesUi.state.deleted')" />
          <div style="font-size:11.5px; color:var(--ink-3); margin-top:3px;">{{ formatRelative(p.archivedAt) }}</div>
        </div>
        <div v-else data-testid="pipeline-state">
          <StatusChip
            :status="p.enabled ? 'active' : 'off'"
            :label="p.enabled ? t('pipelinesUi.state.on') : t('pipelinesUi.state.paused')"
          />
        </div>

        <!-- Last run: real status + relative time from the list payload, and
             its warnings: a run that succeeded with one may have loaded only
             part of the source (one page of a paginated API). -->
        <div v-if="p.lastRunStatus" style="display:flex; align-items:center; gap:8px; min-width:0; flex-wrap:wrap; row-gap:3px;">
          <StatusChip :status="p.lastRunStatus" />
          <span
            v-if="p.lastRunWarnings.length"
            data-testid="last-run-warning-badge"
            :title="runWarningsTitle(p.lastRunWarnings, t)"
            style="display:inline-flex; align-items:center; gap:4px; padding:1px 7px; border-radius:20px; background:var(--warn-soft); color:var(--warn-ink); font-size:11px; font-weight:700; white-space:nowrap;"
          ><Icon name="info" :size="11" />{{ t('pipelinesUi.runWarnings.count', { n: p.lastRunWarnings.length }, p.lastRunWarnings.length) }}</span>
          <span v-if="p.lastRunAt" style="font-size:12px; color:var(--ink-3); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{{ formatRelative(p.lastRunAt) }}</span>
        </div>
        <div v-else style="display:flex; align-items:center; gap:7px;">
          <span style="width:8px; height:8px; border-radius:50%; flex:none; background:var(--ink-3);"></span>
          <span style="font-size:12.5px; color:var(--ink-3);">{{ t('pipelinesUi.neverRun') }}</span>
        </div>

        <!-- Row menu -->
        <div style="position:relative; display:flex; justify-content:flex-end;" @click.stop>
          <button
            data-testid="pipeline-menu"
            @click="toggleMenu(p.id, $event)"
            style="width:30px; height:30px; border:none; background:transparent; border-radius:8px; cursor:pointer; display:flex; align-items:center; justify-content:center; color:var(--ink-3);"
          >
            <Icon name="dots" :size="16" />
          </button>
          <Teleport to="body">
            <div
              v-if="openMenuId === p.id"
              :style="{ position:'fixed', top: menuPos.top + 'px', left: menuPos.left + 'px', zIndex:60, width: MENU_WIDTH + 'px', background:'var(--surface)', border:'1px solid var(--line)', borderRadius:'12px', boxShadow:'var(--shadow-lg)', padding:'5px' }"
              @click.stop
            >
              <button
                v-if="p.archivedAt && canPurge"
                data-testid="pipeline-purge"
                @click="purgePipeline(p)"
                style="display:flex; align-items:center; gap:10px; width:100%; padding:8px 10px; border:none; border-radius:8px; background:transparent; cursor:pointer; font-family:inherit; font-size:13px; font-weight:600; color:var(--err); text-align:left;"
              >
                <Icon name="trash" :size="15" />{{ t('pipelinesUi.menu.purge') }}
              </button>
              <div
                v-else-if="p.archivedAt"
                data-testid="pipeline-purge-admin-only"
                style="display:flex; align-items:flex-start; gap:10px; padding:8px 10px; font-size:12.5px; line-height:1.4; color:var(--ink-3);"
              >
                <Icon name="lock" :size="15" />{{ t('pipelinesUi.menu.purgeAdminOnly') }}
              </div>
              <template v-else>
              <button
                @click="runNow(p.id)"
                style="display:flex; align-items:center; gap:10px; width:100%; padding:8px 10px; border:none; border-radius:8px; background:transparent; cursor:pointer; font-family:inherit; font-size:13px; font-weight:600; color:var(--ink); text-align:left;"
              >
                <Icon name="play" :size="15" />{{ t('pipelinesUi.menu.runNow') }}
              </button>
              <button
                data-testid="pipeline-toggle-enabled"
                @click="toggleEnabled(p)"
                style="display:flex; align-items:center; gap:10px; width:100%; padding:8px 10px; border:none; border-radius:8px; background:transparent; cursor:pointer; font-family:inherit; font-size:13px; font-weight:600; color:var(--ink); text-align:left;"
              >
                <Icon :name="p.enabled ? 'x' : 'check'" :size="15" />{{ p.enabled ? t('pipelinesUi.menu.disable') : t('pipelinesUi.menu.enable') }}
              </button>
              <button
                @click="editPipeline(p.id)"
                style="display:flex; align-items:center; gap:10px; width:100%; padding:8px 10px; border:none; border-radius:8px; background:transparent; cursor:pointer; font-family:inherit; font-size:13px; font-weight:600; color:var(--ink); text-align:left;"
              >
                <Icon name="edit" :size="15" />{{ t('pipelinesUi.menu.edit') }}
              </button>
              <div style="height:1px; background:var(--line-2); margin:4px 6px;"></div>
              <button
                @click="deletePipeline(p)"
                style="display:flex; align-items:center; gap:10px; width:100%; padding:8px 10px; border:none; border-radius:8px; background:transparent; cursor:pointer; font-family:inherit; font-size:13px; font-weight:600; color:var(--err); text-align:left;"
              >
                <Icon name="trash" :size="15" />{{ t('pipelinesUi.menu.delete') }}
              </button>
              </template>
            </div>
          </Teleport>
        </div>
      </div>

      <!-- Expanded: recent runs (full error lives in run.errorMessage) -->
      <div v-if="expandedId === p.id" data-testid="pipeline-runs" :data-pipeline-id="p.id" style="padding:0 20px 16px; border-top:1px dashed var(--line-2); background:var(--inset);">
        <DriftNotice
          v-if="hasDrift(p)"
          :item="p"
          kind="pipeline"
          :path="pipelinePath(p)"
          variant="notice"
          :history-to="p.archivedAt ? undefined : { name: 'pipeline-new', query: { id: p.id } }"
          :dependants="expandedDependants"
          style="padding-top:14px;"
        />
        <div
          v-if="needsConnection(p)"
          role="status"
          data-testid="needs-connection"
          :style="{ marginTop: hasDrift(p) ? '8px' : '14px' }"
          style="display:flex; align-items:flex-start; gap:9px; padding:10px 13px; border-radius:10px; background:var(--warn-soft); color:var(--warn-ink); font-size:12.5px; line-height:1.5;"
        >
          <Icon name="danger" :size="15" :style="{ flex: 'none', marginTop: '2px' }" />
          <div style="min-width:0;">
            <div style="font-weight:700;">{{ t('pipelinesUi.needsConnection.title', { name: p.unresolvedConnection }) }}</div>
            <div>{{ t('pipelinesUi.needsConnection.body', { name: p.unresolvedConnection }) }}</div>
            <RouterLink
              :to="{ name: 'integrations' }"
              style="display:inline-flex; align-items:center; gap:5px; margin-top:4px; font-weight:700; color:inherit;"
            >{{ t('pipelinesUi.needsConnection.link') }}</RouterLink>
          </div>
        </div>
        <div v-if="runsLoading" style="display:flex; justify-content:center; padding:20px 0;">
          <Spinner :size="18" />
        </div>
        <div v-else-if="runs.length === 0" style="padding:16px 0; font-size:13px; color:var(--ink-3);">{{ t('pipelinesUi.runs.empty') }}</div>
        <div v-else>
          <div style="display:grid; grid-template-columns:.9fr 1fr .8fr 2.5fr; gap:12px; padding:12px 0 6px; font-size:11px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; color:var(--ink-3);">
            <div>{{ t('pipelinesUi.runs.status') }}</div>
            <div>{{ t('pipelinesUi.runs.started') }}</div>
            <div>{{ t('pipelinesUi.runs.rows') }}</div>
            <div>{{ t('pipelinesUi.runs.error') }}</div>
          </div>
          <div
            v-for="run in runs"
            :key="run.id"
            data-testid="pipeline-run"
            :data-run-id="run.id"
            :data-linked="run.id === linkedRunId ? 'true' : undefined"
            :aria-current="run.id === linkedRunId ? 'true' : undefined"
            :tabindex="run.id === linkedRunId ? -1 : undefined"
            :style="run.id === linkedRunId ? { background: 'var(--accent-soft)', boxShadow: 'inset 3px 0 0 var(--accent)', margin: '0 -10px', padding: '8px 10px' } : {}"
            style="display:grid; grid-template-columns:.9fr 1fr .8fr 2.5fr; gap:12px; align-items:start; padding:8px 0; border-top:1px solid var(--line-2); font-size:12.5px; scroll-margin:80px;"
          >
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <StatusChip :status="run.status" />
              <!-- A run can succeed and still have missed something (one page
                   of a paginated API): say so next to the status. -->
              <span
                v-if="run.warnings.length"
                data-testid="run-warning-count"
                style="display:inline-flex; align-items:center; gap:4px; font-size:11.5px; font-weight:600; color:var(--warn-ink);"
              >
                <Icon name="info" :size="12" />{{ t('pipelinesUi.runWarnings.count', { n: run.warnings.length }, run.warnings.length) }}
              </span>
            </div>
            <div style="color:var(--ink-2);">{{ formatRelative(run.startedAt) }}</div>
            <div style="color:var(--ink-2);">{{ run.rowsLoaded }}</div>
            <div style="min-width:0;">
              <div :style="{ color: run.status === 'cancelled' ? 'var(--ink-3)' : 'var(--err)' }" style="white-space:pre-line; word-break:break-word;" :title="run.errorMessage">{{ run.errorMessage }}</div>
              <ul v-if="run.warnings.length" data-testid="run-warnings" style="margin:0; padding:0; list-style:none; color:var(--warn-ink); word-break:break-word;">
                <li v-for="(w, i) in run.warnings" :key="i" :data-code="w.code">{{ runWarningText(w, t) }}</li>
              </ul>
              <button
                v-if="run.errorMessage && run.status !== 'cancelled'"
                :disabled="explaining"
                style="display:inline-flex; align-items:center; gap:6px; margin-top:4px; padding:3px 8px; border:1px solid var(--line); border-radius:7px; background:var(--surface); cursor:pointer; font-family:inherit; font-size:11.5px; font-weight:600; color:var(--ink-2);"
                @click="explainRun(p.id, run.id)"
              >
                <Spinner v-if="explaining && explainingRunId === run.id" :size="11" />
                <Icon v-else name="sparkle" :size="11" />
                {{ t('explainUi.button') }}
              </button>
            </div>
          </div>
        </div>
        <ActivityFeed v-if="p.slug" kind="pipeline" :name="p.slug" :uid="p.id" />
      </div>
      </template>
    </div>

    <ExplainPanel :open="explainOpen" :result="explainResult" @close="closeExplain" />
  </div>
</template>
