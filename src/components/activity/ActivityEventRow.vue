<script setup lang="ts">
// One event of the audit trail: when, who (and through what), what, and how
// it ended, with the rest folded under "Details". Everything shown is what
// workspace-api recorded; it records field names, never values, and this
// row keeps it so — a secret field reads as its name and a fingerprint.
//
// `compact` is the form beside a resource or a token: no resource column
// (the section is already about it) and a narrower grid.
//
// Clicking who, the credential or the resource emits `filter`, which the
// Activity page turns into a filter; the sections ignore it.
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AuditEvent, Push } from '../../api/gen/audit_pb.js'
import {
    TONE_STYLE,
    actionVerb,
    formatSize,
    fromGit,
    knownKind,
    knownOutcome,
    mcpTool,
    outcomeTone,
    refName,
    resourceRoute,
} from '../../lib/audit'
import { commitRepo } from '../../lib/gitLinks'
import { formatRelative } from '../../lib/workflow'
import CommitRef from '../ui/CommitRef.vue'
import CopyButton from '../ui/CopyButton.vue'
import Icon from '../ui/Icon.vue'
import type { IconName } from '../ui/icons'

// showResource: the compact form beside a token, which is not about one
// resource, still says what each event changed.
const props = defineProps<{ event: AuditEvent; now: number; compact?: boolean; showResource?: boolean; first?: boolean }>()
const emit = defineEmits<{ filter: [field: 'actor' | 'credential' | 'resource', value: string, kind?: string] }>()

const { t, te, locale } = useI18n()
const open = ref(false)

const ev = computed(() => props.event)
const actor = computed(() => ev.value.actor)
const resource = computed(() => ev.value.resource)
const detail = computed(() => ev.value.detail)

const when = computed(() => formatRelative(ev.value.occurredAt, props.now, locale.value))
const whenFull = computed(() => {
    const d = new Date(ev.value.occurredAt)
    return Number.isNaN(d.getTime()) ? ev.value.occurredAt : d.toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'medium' })
})

const ACTOR_ICON: Record<string, IconName> = { person: 'user', token: 'lock', git: 'link', system: 'server' }
const actorIcon = computed<IconName>(() => ACTOR_ICON[actor.value?.kind ?? ''] ?? 'user')

const who = computed(() => {
    const a = actor.value
    if (!a) return '—'
    if (a.label) return a.label
    if (te(`activityUi.actorKind.${a.kind}`)) return t(`activityUi.actorKind.${a.kind}`)
    return a.id || '—'
})

const through = computed(() => {
    const a = actor.value
    if (!a?.client) return ''
    return te(`activityUi.client.${a.client}`) ? t(`activityUi.client.${a.client}`) : a.client
})

function kindLabel(kind: string): string {
    return knownKind(kind) && te(`activityUi.kind.${kind}`) ? t(`activityUi.kind.${kind}`) : kind
}

const what = computed(() => {
    const tool = mcpTool(ev.value.action, detail.value?.tool ?? '')
    if (tool) return t('activityUi.mcpCall', { tool })
    const verb = actionVerb(ev.value.action)
    if (!verb) return ev.value.action
    return t(`activityUi.verb.${verb}`)
})

const resourceLabel = computed(() => {
    const r = resource.value
    if (!r?.kind) return ''
    return kindLabel(r.kind)
})

const resourceTo = computed(() => (resource.value ? resourceRoute(resource.value.kind, resource.value.uid) : null))

const tone = computed(() => TONE_STYLE[outcomeTone(ev.value.outcome)])
const outcomeLabel = computed(() =>
    knownOutcome(ev.value.outcome) ? t(`activityUi.outcome.${ev.value.outcome}`) : ev.value.outcome || '—',
)
const outcomeHelp = computed(() => {
    const o = ev.value.outcome
    if (o === 'unknown' || o === 'pending') return t(`activityUi.outcomeHelp.${o}`)
    return ev.value.errorCode || ''
})

const git = computed(() => fromGit(ev.value))
// The commits the event made or took in; a git event lists up to 20 of
// the commits git made since the workspace's last one.
const commits = computed(() => ev.value.commits)
const commitsMore = computed(() => {
    const total = detail.value?.commitsTotal ?? 0
    return total > commits.value.length ? total - commits.value.length : 0
})

interface Row {
    key: string
    label: string
    value: string
    mono?: boolean
}

const rows = computed<Row[]>(() => {
    const out: Row[] = []
    const e = ev.value
    const a = actor.value
    const d = detail.value
    out.push({ key: 'action', label: t('activityUi.detail.action'), value: e.action, mono: true })
    if (e.procedure) out.push({ key: 'procedure', label: t('activityUi.detail.procedure'), value: e.procedure, mono: true })
    if (through.value) out.push({ key: 'client', label: t('activityUi.detail.client'), value: through.value })
    if (a?.credentialLabel) out.push({ key: 'credential', label: t('activityUi.detail.credential'), value: a.credentialLabel })
    if (resource.value?.name) {
        out.push({ key: 'resource', label: t('activityUi.detail.resource'), value: `${kindLabel(resource.value.kind)} · ${resource.value.name}` })
    }
    if (e.versionBefore || e.versionAfter) {
        out.push({ key: 'version', label: t('activityUi.detail.version'), value: `${e.versionBefore || '—'} → ${e.versionAfter || '—'}`, mono: true })
    }
    if (d?.fields.length) out.push({ key: 'fields', label: t('activityUi.detail.fields'), value: d.fields.join(', '), mono: true })
    if (d?.sql) out.push({ key: 'sql', label: t('activityUi.detail.sql'), value: `${d.sql.kind || '—'} · ${formatSize(d.sql.bytes)}`, mono: true })
    if (d?.runId) out.push({ key: 'run', label: t('activityUi.detail.run'), value: d.runId, mono: true })
    if (d?.scopes.length) out.push({ key: 'scopes', label: t('activityUi.detail.scopes'), value: d.scopes.join(', '), mono: true })
    if (d?.expiresAt) out.push({ key: 'expires', label: t('activityUi.detail.expires'), value: d.expiresAt, mono: true })
    if (d?.mintedBy) out.push({ key: 'minted', label: t('activityUi.detail.mintedBy'), value: d.mintedBy })
    if (d?.claimedAuthor) out.push({ key: 'author', label: t('activityUi.detail.claimedAuthor'), value: d.claimedAuthor })
    // Who pushed, as the workspace's Gitea reported it: shown beside the
    // claimed author on every git event, "not recorded" included.
    if (d?.claimedAuthor || d?.pusherSource) out.push({ key: 'pusher', label: t('activityUi.detail.pusher'), value: pusherText(d.pusher, d.pusherSource) })
    // Every push of that commit when there was more than one: a push
    // repeated after it was undone (perhaps by someone else), or one to
    // another branch first.
    if (d && d.pushes.length > 1) out.push({ key: 'pushes', label: t('activityUi.detail.pushes'), value: pushesText(d.pushes, d.pushesTruncated) })
    if (e.errorCode) out.push({ key: 'error', label: t('activityUi.detail.errorCode'), value: e.errorCode, mono: true })
    if (d?.errorField) out.push({ key: 'errorField', label: t('activityUi.detail.errorField'), value: d.errorField, mono: true })
    if (a?.userAgent) out.push({ key: 'ua', label: t('activityUi.detail.userAgent'), value: a.userAgent, mono: true })
    if (a?.clientIp) out.push({ key: 'ip', label: t('activityUi.detail.clientIp'), value: a.clientIp, mono: true })
    if (a?.correlationId) out.push({ key: 'corr', label: t('activityUi.detail.correlation'), value: a.correlationId, mono: true })
    if (e.parentId) out.push({ key: 'parent', label: t('activityUi.detail.parent'), value: e.parentId, mono: true })
    if (e.traceId) out.push({ key: 'trace', label: t('activityUi.detail.trace'), value: e.traceId, mono: true })
    return out
})

// pusherText says who pushed and how that is known: a signed delivery names
// the account, the activity feed fills in a missed one and may hide it.
function pusherText(pusher: string, source: string): string {
    if (source === 'feed') return pusher ? t('activityUi.detail.pusherFeed', { login: pusher }) : t('activityUi.detail.pusherHidden')
    return pusher || t('activityUi.detail.pusherUnknown')
}

// pushesText lists the pushes oldest first: who, to which branch, when.
function pushesText(pushes: readonly Push[], truncated: boolean): string {
    const listed = pushes.map((p) => {
        const at = new Date(p.receivedAt)
        const when = Number.isNaN(at.getTime()) ? p.receivedAt : at.toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
        const where = p.ref ? ` → ${refName(p.ref)}` : ''
        return `${pusherText(p.pusher, p.source)}${where}${when ? ` · ${when}` : ''}`
    })
    if (truncated) listed.unshift(t('activityUi.detail.pushesEarlier'))
    return listed.join('; ')
}

// Enter or Space on the row toggles it; on a button or link inside it, that
// control's own action runs instead.
function onKey(e: KeyboardEvent) {
    if (e.target !== e.currentTarget) return
    e.preventDefault()
    open.value = !open.value
}

const COLS = computed(() => (props.compact ? '110px minmax(0,1.1fr) minmax(0,1.6fr) 104px 26px' : '128px minmax(0,1.1fr) minmax(0,1.8fr) 112px 26px'))
</script>

<template>
  <div data-testid="activity-event" :data-event-id="ev.id" :data-outcome="ev.outcome" :style="{ borderTop: first ? 'none' : '1px solid var(--line-2)' }">
    <div
      role="button"
      tabindex="0"
      class="grid cursor-pointer items-center gap-[12px] py-[9px] text-[12.5px]"
      :class="compact ? 'px-0' : 'px-[22px]'"
      :style="{ gridTemplateColumns: COLS }"
      :aria-expanded="open"
      @click="open = !open"
      @keydown.enter="onKey"
      @keydown.space="onKey"
    >
      <div class="truncate" style="color: var(--ink-2)" :title="whenFull">{{ when }}</div>

      <div class="flex min-w-0 items-center gap-2">
        <span
          class="flex h-[24px] w-[24px] flex-none items-center justify-center rounded-md"
          style="background: var(--surface-2); border: 1px solid var(--line); color: var(--ink-3)"
        ><Icon :name="actorIcon" :size="12" /></span>
        <div class="min-w-0">
          <button
            v-if="!compact && actor?.id"
            type="button"
            data-testid="activity-actor"
            class="block max-w-full cursor-pointer truncate border-none bg-transparent p-0 text-left font-sans text-[12.5px] font-semibold hover:underline"
            style="color: var(--ink)"
            :title="t('activityUi.filters.onlyThis') + ': ' + actor.id"
            @click.stop="emit('filter', 'actor', actor.id)"
          >{{ who }}</button>
          <div v-else class="truncate font-semibold" data-testid="activity-actor" :title="actor?.id">{{ who }}</div>
          <div class="truncate text-[11.5px]" style="color: var(--ink-3)">
            {{ through }}<template v-if="actor?.credentialLabel">
              ·
              <button
                v-if="!compact && actor.credentialId"
                type="button"
                data-testid="activity-credential"
                class="cursor-pointer border-none bg-transparent p-0 font-sans text-[11.5px] hover:underline"
                style="color: var(--ink-3)"
                :title="t('activityUi.filters.onlyThis') + ': ' + actor.credentialId"
                @click.stop="emit('filter', 'credential', actor.credentialId)"
              >{{ actor.credentialLabel }}</button>
              <span v-else :title="actor.credentialId">{{ actor.credentialLabel }}</span>
            </template>
          </div>
        </div>
      </div>

      <div class="min-w-0">
        <div class="flex min-w-0 items-baseline gap-1.5">
          <span class="truncate font-semibold" data-testid="activity-what" :title="ev.action">{{ what }}</span>
          <span v-if="git" class="flex-none rounded px-1.5 text-[10.5px] font-bold" style="background: var(--info-soft); color: var(--info-ink)">git</span>
        </div>
        <div v-if="(!compact || showResource) && resource?.kind" class="flex min-w-0 items-center gap-1 text-[11.5px]" style="color: var(--ink-3)">
          <span class="flex-none">{{ resourceLabel }}</span>
          <template v-if="resource.name">
            <span class="flex-none">·</span>
            <RouterLink
              v-if="resourceTo"
              :to="resourceTo"
              data-testid="activity-resource-link"
              class="truncate font-mono hover:underline"
              style="color: var(--accent)"
              @click.stop
            >{{ resource.name }}</RouterLink>
            <span v-else class="truncate font-mono">{{ resource.name }}</span>
            <button
              type="button"
              data-testid="activity-resource-filter"
              class="flex flex-none cursor-pointer items-center border-none bg-transparent p-0"
              style="color: var(--ink-3)"
              :title="t('activityUi.filters.onlyThis')"
              :aria-label="t('activityUi.filters.onlyThis')"
              @click.stop="emit('filter', 'resource', resource.name, resource.kind)"
            ><Icon name="sliders" :size="11" /></button>
          </template>
        </div>
      </div>

      <div>
        <span
          data-testid="activity-outcome"
          class="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[11.5px] font-bold"
          :style="{ background: tone.bg, color: tone.fg }"
          :title="outcomeHelp"
        >
          <span class="h-[7px] w-[7px] rounded-full" :style="{ background: tone.dot }" />{{ outcomeLabel }}
        </span>
      </div>

      <Icon name="chevronDown" :size="14" :style="{ color: 'var(--ink-3)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }" />
    </div>

    <div
      v-if="open"
      data-testid="activity-detail"
      class="mb-2 rounded-[10px] px-[14px] py-[10px] text-[12px]"
      :class="compact ? 'mx-0' : 'mx-[22px]'"
      style="background: var(--inset)"
    >
      <dl class="m-0 grid gap-x-4 gap-y-[5px]" style="grid-template-columns: max-content minmax(0, 1fr)">
        <template v-for="r in rows" :key="r.key">
          <dt style="color: var(--ink-3)">{{ r.label }}</dt>
          <dd class="m-0 break-words" :class="r.mono ? 'font-mono text-[11.5px]' : ''" style="color: var(--ink)">{{ r.value }}</dd>
        </template>

        <template v-if="detail?.secrets.length">
          <dt style="color: var(--ink-3)">{{ t('activityUi.detail.secrets') }}</dt>
          <dd class="m-0" data-testid="activity-secrets">
            <div v-for="s in detail.secrets" :key="s.field" class="flex flex-wrap items-center gap-1.5">
              <Icon name="lock" :size="11" :style="{ color: 'var(--ink-3)' }" />
              <span class="font-mono text-[11.5px]">{{ s.field }}</span>
              <span style="color: var(--ink-3)">({{ t('activityUi.detail.secretNote') }}<template v-if="s.fingerprint">; {{ t('activityUi.detail.sameSecret', { fp: s.fingerprint.slice(0, 12) }) }}</template>)</span>
            </div>
          </dd>
        </template>

        <template v-if="detail?.files.length">
          <dt style="color: var(--ink-3)">{{ t('activityUi.detail.files') }}</dt>
          <dd class="m-0">
            <div v-for="f in detail.files" :key="f.repo + f.path + f.commit" class="font-mono text-[11.5px]">
              {{ f.repo }}:{{ f.path }}<template v-if="f.deleted"> ({{ t('activityUi.detail.deleted') }})</template><template v-if="f.branch"> {{ t('activityUi.detail.onBranch', { branch: f.branch }) }}</template>
            </div>
          </dd>
        </template>

        <template v-if="commits.length">
          <dt style="color: var(--ink-3)">{{ t('activityUi.detail.commits') }}</dt>
          <dd class="m-0" data-testid="activity-commits">
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                v-for="c in commits"
                :key="c"
                data-testid="activity-commit"
                :data-sha="c"
                class="inline-flex items-center gap-1 rounded-md py-[1px] pl-1.5 pr-[2px] font-mono text-[11.5px]"
                style="background: var(--surface); border: 1px solid var(--line)"
              ><CommitRef :sha="c" :repo="commitRepo(ev, c)" /><CopyButton :value="c" :size="20" :aria-label="t('activityUi.detail.copyCommit')" /></span>
              <span v-if="commitsMore" style="color: var(--ink-3)">{{ t('activityUi.detail.commitsMore', { n: commitsMore }) }}</span>
            </div>
          </dd>
        </template>
      </dl>
      <div v-if="detail?.truncated" class="mt-1.5" style="color: var(--ink-3)">{{ t('activityUi.detail.truncated') }}</div>
    </div>
  </div>
</template>
