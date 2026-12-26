<script setup lang="ts">
// The machine the workspace runs on (machine.v1.MachineService): backups,
// the nightly jobs, what its Argo CD has applied, memory and disk. Read only.
// Every part may be unknown on its own (no read grant, not on Kubernetes, …):
// such a part says why instead of failing the page.
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Code, ConnectError } from '@connectrpc/connect'
import { machineClient } from '../api'
import { errorMessage } from '../api/errors'
import type { GetMachineStatusResponse, JobStatus } from '../api/gen/machine_pb'
import Icon from '../components/ui/Icon.vue'
import Spinner from '../components/ui/Spinner.vue'
import StatusChip from '../components/ui/StatusChip.vue'
import {
  BACKUP_STALE_HOURS,
  ageHours,
  appsNeedingLook,
  clampPercent,
  formatBytes,
  reasonKey,
  shortRevision,
  usedTone,
  type Tone,
} from '../lib/machine'

const { t, locale } = useI18n()

const loading = ref(true)
const refreshing = ref(false)
const unavailable = ref(false)
const failure = ref('')
const status = ref<GetMachineStatusResponse | null>(null)

async function load() {
  refreshing.value = true
  try {
    status.value = await machineClient.getMachineStatus({})
    unavailable.value = false
    failure.value = ''
  } catch (err) {
    if (err instanceof ConnectError && (err.code === Code.Unimplemented || err.code === Code.NotFound)) {
      unavailable.value = true
    } else {
      failure.value = errorMessage(err, t('machineUi.loadFailed'))
    }
  } finally {
    refreshing.value = false
    loading.value = false
  }
}
onMounted(load)

/** "Unknown: not permitted to read it" — or the server's words for a reason this build does not know. */
function unknownText(reason: string): string {
  const key = reasonKey(reason)
  return t('machineUi.unknown', { reason: key ? t(`machineUi.reason.${key}`) : reason })
}

const readAt = computed(() => status.value?.now ?? '')
const nowMs = computed(() => (readAt.value ? Date.parse(readAt.value) : Date.now()))

function relative(iso: string, from = nowMs.value): string {
  const h = ageHours(iso, from)
  if (h === null) return ''
  const rtf = new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto' })
  const min = Math.round(h * 60)
  if (min < 60) return rtf.format(-min, 'minute')
  if (h < 48) return rtf.format(-Math.round(h), 'hour')
  return rtf.format(-Math.round(h / 24), 'day')
}
function absolute(iso: string): string {
  return iso ? new Date(iso).toLocaleString(locale.value) : ''
}

// --- Backups ---------------------------------------------------------------
const backups = computed(() => status.value?.backups)
const backupStale = computed(() => {
  const b = backups.value
  if (!b || b.unknownReason) return false
  const h = ageHours(b.newestAt, nowMs.value)
  return h === null || h > BACKUP_STALE_HOURS
})

// --- Jobs ------------------------------------------------------------------
const jobs = computed(() => status.value?.jobs ?? [])
function jobChip(j: JobStatus): { status: string; label: string } {
  if (j.lastRunFailed) return { status: 'failed', label: t('machineUi.jobs.failed') }
  if (j.activeRuns > 0) return { status: 'running', label: t('machineUi.jobs.running') }
  if (j.suspended) return { status: 'off', label: t('machineUi.jobs.suspended') }
  return { status: 'success', label: t('machineUi.jobs.ok') }
}

// --- Applications ----------------------------------------------------------
const apps = computed(() => status.value?.applications)
const appList = computed(() => apps.value?.applications ?? [])
const badApps = computed(() => appsNeedingLook(appList.value))

// --- Memory and disk -------------------------------------------------------
const memory = computed(() => status.value?.pressure?.memory)
const disk = computed(() => status.value?.pressure?.disk)
const memoryUsed = computed(() => (memory.value ? clampPercent(100 - memory.value.availablePercent) : 0))
const diskUsed = computed(() => (disk.value ? clampPercent(disk.value.usedPercent) : 0))

const TONE_COLOR: Record<Tone, string> = { ok: 'var(--ok)', warn: 'var(--warn)', err: 'var(--err)' }
</script>

<template>
  <div class="mx-auto px-[34px] pb-20 pt-[34px]" style="max-width:880px">
    <div class="mb-[22px] flex items-start justify-between gap-4">
      <div>
        <h1 class="m-0 mb-[5px] text-[25px] font-bold tracking-[-.02em]">{{ t('machineUi.title') }}</h1>
        <div class="text-[13.5px] text-ink-2">{{ t('machineUi.intro') }}</div>
      </div>
      <button
        v-if="!loading && !unavailable"
        data-testid="machine-refresh"
        :disabled="refreshing"
        class="flex flex-none items-center gap-2 rounded-[10px] border px-3 py-[7px] text-[13px] font-semibold"
        style="background:var(--surface); border-color:var(--line); color:var(--ink); cursor:pointer"
        @click="load"
      >
        <Spinner v-if="refreshing" :size="14" /><Icon v-else name="refresh" :size="14" />{{ t('machineUi.refresh') }}
      </button>
    </div>

    <div v-if="loading" class="flex items-center justify-center py-24 text-ink-3">
      <Spinner :size="24" />
    </div>

    <div
      v-else-if="unavailable"
      data-testid="machine-unavailable"
      class="flex flex-col items-center gap-2.5 rounded-2xl border px-[22px] py-[46px] text-center"
      style="background:var(--surface); border-color:var(--line); box-shadow:var(--shadow); color:var(--ink-3)"
    >
      <Icon name="server" :size="26" />
      <div class="text-[13.5px]">{{ t('machineUi.unavailable') }}</div>
    </div>

    <div
      v-else-if="!status"
      data-testid="machine-failed"
      class="rounded-2xl border px-[22px] py-[18px] text-[13.5px]"
      style="background:var(--err-soft); border-color:var(--line); color:var(--err-ink)"
    >
      {{ failure }}
    </div>

    <div v-else class="flex flex-col gap-4">
      <div v-if="failure" class="rounded-xl px-4 py-2.5 text-[13px]" style="background:var(--err-soft); color:var(--err-ink)">{{ failure }}</div>

      <!-- Attention -->
      <section
        data-testid="machine-attention"
        class="rounded-2xl border px-[22px] py-[18px]"
        :style="{ background: status.attention.length ? 'var(--warn-soft)' : 'var(--surface)', borderColor: 'var(--line)', boxShadow: 'var(--shadow)' }"
      >
        <div class="mb-1.5 flex items-center justify-between gap-3">
          <h2 class="m-0 text-[15px] font-bold">{{ t('machineUi.attention.title') }}</h2>
          <span v-if="readAt" class="text-[12px] text-ink-3" :title="absolute(readAt)">{{ t('machineUi.readAt', { time: relative(readAt, Date.now()) }) }}</span>
        </div>
        <ul v-if="status.attention.length" class="m-0 flex list-disc flex-col gap-1 pl-5 text-[13.5px]" style="color:var(--warn-ink)">
          <li v-for="(line, i) in status.attention" :key="i">{{ line }}</li>
        </ul>
        <div v-else class="text-[13.5px] text-ink-2">{{ t('machineUi.attention.none') }}</div>
      </section>

      <!-- Backups -->
      <section data-testid="machine-backups" class="rounded-2xl border px-[22px] py-[18px]" style="background:var(--surface); border-color:var(--line); box-shadow:var(--shadow)">
        <h2 class="m-0 mb-3 flex items-center gap-2 text-[15px] font-bold"><Icon name="snapshot" :size="16" />{{ t('machineUi.backups.title') }}</h2>
        <div v-if="!backups || backups.unknownReason" class="text-[13.5px] text-ink-3">{{ unknownText(backups?.unknownReason ?? 'unavailable') }}</div>
        <template v-else>
          <div class="grid gap-4" style="grid-template-columns: repeat(auto-fit, minmax(160px, 1fr))">
            <div>
              <div class="text-[12px] text-ink-3">{{ t('machineUi.backups.count') }}</div>
              <div class="text-[20px] font-bold" data-testid="machine-backup-count">{{ backups.count }}</div>
            </div>
            <div>
              <div class="text-[12px] text-ink-3">{{ t('machineUi.backups.newest') }}</div>
              <div v-if="backups.newestAt" class="text-[15px] font-semibold" :style="{ color: backupStale ? 'var(--err)' : 'var(--ink)' }" :title="absolute(backups.newestAt)" data-testid="machine-backup-newest">
                {{ relative(backups.newestAt) }}
              </div>
              <div v-else class="text-[15px] font-semibold" style="color:var(--err)">{{ t('machineUi.backups.none') }}</div>
              <div v-if="backupStale && backups.newestAt" class="text-[12px]" style="color:var(--err-ink)">{{ t('machineUi.backups.stale') }}</div>
            </div>
            <div v-if="backups.newestAt">
              <div class="text-[12px] text-ink-3">{{ t('machineUi.backups.size') }}</div>
              <div class="text-[15px] font-semibold" data-testid="machine-backup-size">{{ formatBytes(backups.newestSizeBytes) }}</div>
              <div class="text-[12px] text-ink-3">{{ t('machineUi.backups.files', { n: backups.newestFileCount }, backups.newestFileCount) }}</div>
            </div>
          </div>
          <div v-if="backups.truncated" class="mt-2 text-[12px] text-ink-3">{{ t('machineUi.backups.truncated') }}</div>
        </template>
      </section>

      <!-- Jobs -->
      <section data-testid="machine-jobs" class="rounded-2xl border px-[22px] py-[18px]" style="background:var(--surface); border-color:var(--line); box-shadow:var(--shadow)">
        <h2 class="m-0 mb-3 flex items-center gap-2 text-[15px] font-bold"><Icon name="clock" :size="16" />{{ t('machineUi.jobs.title') }}</h2>
        <div v-if="!jobs.length" class="text-[13.5px] text-ink-3">{{ t('machineUi.jobs.none') }}</div>
        <div v-for="j in jobs" :key="j.name" :data-testid="`machine-job-${j.name}`" class="flex flex-wrap items-center justify-between gap-3 border-t py-2.5 first-of-type:border-t-0" style="border-color:var(--line-2)">
          <div class="min-w-0">
            <div class="text-[13.5px] font-semibold">{{ j.name }}</div>
            <div v-if="j.unknownReason" class="text-[12.5px] text-ink-3">{{ unknownText(j.unknownReason) }}</div>
            <div v-else class="text-[12.5px] text-ink-3">
              {{ t('machineUi.jobs.lastSuccess') }}:
              <span :title="absolute(j.lastSuccessfulTime)">{{ j.lastSuccessfulTime ? relative(j.lastSuccessfulTime) : t('machineUi.jobs.never') }}</span>
              <template v-if="j.lastScheduleTime">
                · {{ t('machineUi.jobs.lastRun') }}: <span :title="absolute(j.lastScheduleTime)">{{ relative(j.lastScheduleTime) }}</span>
              </template>
              <template v-if="j.schedule"> · <code>{{ j.schedule }}</code></template>
            </div>
          </div>
          <StatusChip v-if="!j.unknownReason" :status="jobChip(j).status" :label="jobChip(j).label" />
        </div>
      </section>

      <!-- Applications -->
      <section data-testid="machine-apps" class="rounded-2xl border px-[22px] py-[18px]" style="background:var(--surface); border-color:var(--line); box-shadow:var(--shadow)">
        <h2 class="m-0 mb-3 flex items-center gap-2 text-[15px] font-bold"><Icon name="apps" :size="16" />{{ t('machineUi.apps.title') }}</h2>
        <div v-if="!apps || apps.unknownReason" class="text-[13.5px] text-ink-3">{{ unknownText(apps?.unknownReason ?? 'unavailable') }}</div>
        <template v-else>
          <div v-if="apps.rootTargetRevision" class="mb-2 text-[12.5px] text-ink-3">
            {{ t('machineUi.apps.pinned') }}:
            <code data-testid="machine-pinned" :title="apps.rootTargetRevision">{{ shortRevision(apps.rootTargetRevision) }}</code>
          </div>
          <div v-if="!appList.length" class="text-[13.5px] text-ink-3">{{ t('machineUi.apps.none') }}</div>
          <div v-else-if="!badApps.length" class="text-[13.5px]" style="color:var(--ok-ink)">{{ t('machineUi.apps.allGood', { n: appList.length }) }}</div>
          <template v-else>
            <div class="mb-1.5 text-[13.5px]" style="color:var(--warn-ink)">{{ t('machineUi.apps.notGood', { bad: badApps.length, n: appList.length }) }}</div>
            <div v-for="(a, i) in badApps" :key="a.name" :data-testid="`machine-app-${a.name}`" class="py-2" :class="{ 'border-t': i > 0 }" style="border-color:var(--line-2)">
              <div class="flex flex-wrap items-center gap-2 text-[13.5px]">
                <span class="font-semibold">{{ a.name }}</span>
                <span class="rounded-full px-2 py-[2px] text-[11.5px] font-bold" style="background:var(--inset); color:var(--ink-2)">{{ a.syncStatus || '?' }}</span>
                <span class="rounded-full px-2 py-[2px] text-[11.5px] font-bold" style="background:var(--inset); color:var(--ink-2)">{{ a.healthStatus || '?' }}</span>
                <code v-if="a.revision" class="text-[12px] text-ink-3" :title="a.revision">{{ shortRevision(a.revision) }}</code>
              </div>
              <div v-if="a.conditionMessage" class="mt-1 break-words text-[12.5px] text-ink-3">{{ a.conditionMessage }}</div>
            </div>
          </template>
        </template>
      </section>

      <!-- Memory and disk -->
      <section data-testid="machine-pressure" class="rounded-2xl border px-[22px] py-[18px]" style="background:var(--surface); border-color:var(--line); box-shadow:var(--shadow)">
        <h2 class="m-0 mb-3 flex items-center gap-2 text-[15px] font-bold"><Icon name="server" :size="16" />{{ t('machineUi.pressure.title') }}</h2>
        <div class="flex flex-col gap-4">
          <div data-testid="machine-memory">
            <div class="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span class="font-semibold">{{ t('machineUi.pressure.memory') }}</span>
              <span v-if="memory && !memory.unknownReason" class="text-ink-3">
                {{ t('machineUi.pressure.used', { used: formatBytes(memory.totalBytes - memory.availableBytes), total: formatBytes(memory.totalBytes) }) }}
                · {{ Math.round(memoryUsed) }}%
              </span>
            </div>
            <div v-if="!memory || memory.unknownReason" class="text-[13px] text-ink-3">{{ unknownText(memory?.unknownReason ?? 'unavailable') }}</div>
            <div
              v-else
              role="meter"
              :aria-label="t('machineUi.pressure.memory')"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="Math.round(memoryUsed)"
              class="h-2 overflow-hidden rounded-full"
              style="background:var(--inset)"
            >
              <div class="h-full rounded-full" :style="{ width: memoryUsed + '%', background: TONE_COLOR[usedTone(memoryUsed)] }" />
            </div>
          </div>
          <div data-testid="machine-disk">
            <div class="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span class="font-semibold">{{ t('machineUi.pressure.disk') }}</span>
              <span v-if="disk && !disk.unknownReason" class="text-ink-3">
                {{ t('machineUi.pressure.free', { free: formatBytes(disk.availableBytes) }) }} · {{ Math.round(diskUsed) }}%
              </span>
            </div>
            <div v-if="!disk || disk.unknownReason" class="text-[13px] text-ink-3">{{ unknownText(disk?.unknownReason ?? 'unavailable') }}</div>
            <div
              v-else
              role="meter"
              :aria-label="t('machineUi.pressure.disk')"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="Math.round(diskUsed)"
              class="h-2 overflow-hidden rounded-full"
              style="background:var(--inset)"
            >
              <div class="h-full rounded-full" :style="{ width: diskUsed + '%', background: TONE_COLOR[usedTone(diskUsed)] }" />
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
