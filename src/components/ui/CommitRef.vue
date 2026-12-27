<script setup lang="ts">
// A commit as the Console shows it: its short sha, linked to the commit's page
// in the workspace's Gitea when the workspace advertises where that is
// (lib/gitLinks.ts), and plain text otherwise. The full sha is the title.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { commitUrl } from '../../lib/gitLinks'
import { useWorkspaceStore } from '../../stores/workspace'

const props = defineProps<{ sha: string; repo: string }>()
const { t } = useI18n()
const workspace = useWorkspaceStore()

const href = computed(() => commitUrl(workspace.gitWeb, props.repo, props.sha))
const short = computed(() => props.sha.slice(0, 8))
</script>

<template>
  <a
    v-if="href"
    :href="href"
    target="_blank"
    rel="noopener noreferrer"
    data-testid="commit-link"
    class="font-mono hover:underline"
    style="color: var(--accent)"
    :title="`${t('common.openCommit')}: ${sha}`"
    @click.stop
  >{{ short }}</a>
  <span v-else class="font-mono" :title="sha">{{ short }}</span>
</template>
