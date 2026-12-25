<script setup lang="ts">
// A definition and its file in the workspace's git repository disagree
// (workspace-api refused_blob_sha / deletion_pending): a git edit was refused,
// or the file is gone and the deletion is held. `badge` is the list row's
// marker; `notice` is the detail's explanation with the next step.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteLocationRaw } from 'vue-router'
import Icon from './ui/Icon.vue'
import { hasDependants, shortSha, type Dependants, type DefinitionKind, type DriftLike } from '../lib/drift'
import { useInUse } from '../composables/useDependants'

const props = defineProps<{
  item: DriftLike
  kind: DefinitionKind
  // The definition file's path (lib/drift definitionPath), or the item's name
  // when it has no slug.
  path: string
  variant: 'badge' | 'notice'
  // Where the refused file and the commits that touched it can be seen.
  historyTo?: RouteLocationRaw
  // What still uses it (pipelines and transformations): a held deletion with
  // dependants waits for them; without, it is the mass-deletion guard.
  dependants?: Dependants | null
}>()

const { t } = useI18n()
const inUse = useInUse()

const refusedSha = computed(() => shortSha(props.item.refusedBlobSha))

const pendingBody = computed(() => {
  const d = props.dependants
  // Not known yet (or the lookup failed): the guard's text would tell the user
  // to delete something the server may refuse, so say nothing until it is.
  if (props.kind !== 'workflow' && !d) return ''
  if (props.kind !== 'workflow' && d && hasDependants(d)) {
    return t(`driftUi.pending.inUse.${props.kind}`, { path: props.path, dependants: inUse.names(d) })
  }
  return t('driftUi.pending.held', { path: props.path })
})
</script>

<template>
  <!-- List row: one pill per state, the detail's title as the tooltip. -->
  <span v-if="variant === 'badge'" style="display:inline-flex; gap:5px; flex-wrap:wrap;">
    <span
      v-if="item.refusedBlobSha"
      data-testid="drift-badge-refused"
      :title="t('driftUi.refused.title', { sha: refusedSha })"
      style="display:inline-flex; align-items:center; gap:4px; padding:1px 7px; border-radius:20px; background:var(--warn-soft); color:var(--warn-ink); font-size:11px; font-weight:700; white-space:nowrap; font-family:inherit;"
    ><Icon name="danger" :size="11" />{{ t('driftUi.badge.refused') }}</span>
    <span
      v-if="item.deletionPending"
      data-testid="drift-badge-pending"
      :title="t('driftUi.pending.title')"
      style="display:inline-flex; align-items:center; gap:4px; padding:1px 7px; border-radius:20px; background:var(--warn-soft); color:var(--warn-ink); font-size:11px; font-weight:700; white-space:nowrap; font-family:inherit;"
    ><Icon name="trash" :size="11" />{{ t('driftUi.badge.pending') }}</span>
  </span>

  <div v-else-if="item.refusedBlobSha || item.deletionPending" style="display:flex; flex-direction:column; gap:8px;">
    <div
      v-if="item.refusedBlobSha"
      role="status"
      data-testid="drift-refused"
      style="display:flex; align-items:flex-start; gap:9px; padding:10px 13px; border-radius:10px; background:var(--warn-soft); color:var(--warn-ink); font-size:12.5px; line-height:1.5;"
    >
      <Icon name="danger" :size="15" :style="{ flex: 'none', marginTop: '2px' }" />
      <div style="min-width:0;">
        <div style="font-weight:700;">{{ t('driftUi.refused.title', { sha: refusedSha }) }}</div>
        <div>{{ t('driftUi.refused.body', { path }) }}</div>
        <RouterLink
          v-if="historyTo"
          :to="historyTo"
          data-testid="drift-refused-link"
          style="display:inline-flex; align-items:center; gap:5px; margin-top:4px; font-weight:700; color:inherit;"
        ><Icon name="clock" :size="12" />{{ t(kind === 'pipeline' ? 'driftUi.refused.link.pipeline' : 'driftUi.refused.link.file') }}</RouterLink>
      </div>
    </div>
    <div
      v-if="item.deletionPending"
      role="status"
      data-testid="drift-pending"
      style="display:flex; align-items:flex-start; gap:9px; padding:10px 13px; border-radius:10px; background:var(--warn-soft); color:var(--warn-ink); font-size:12.5px; line-height:1.5;"
    >
      <Icon name="trash" :size="15" :style="{ flex: 'none', marginTop: '2px' }" />
      <div style="min-width:0;">
        <div style="font-weight:700;">{{ t('driftUi.pending.title') }}</div>
        <div v-if="pendingBody">{{ pendingBody }}</div>
      </div>
    </div>
  </div>
</template>
