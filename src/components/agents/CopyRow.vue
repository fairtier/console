<script setup lang="ts">
// A labelled single-line value with a copy button: the MCP URL, a client ID,
// a header value. Long values are cut visually, never in what is copied.
import CopyButton from '../ui/CopyButton.vue'

defineProps<{ label: string; value: string; testid?: string }>()
</script>

<template>
  <div class="grid items-center gap-[10px]" style="grid-template-columns: minmax(64px, auto) minmax(0, 1fr) auto">
    <span class="text-[12.5px] font-semibold" style="color: var(--ink-3)">{{ label }}</span>
    <span
      :data-testid="testid"
      class="overflow-hidden text-ellipsis whitespace-nowrap rounded-lg px-[11px] py-2 font-mono text-[13px]"
      style="color: var(--ink); background: var(--inset)"
      :title="value"
      >{{ value }}</span
    >
    <CopyButton :value="value" :size="34" />
  </div>
</template>
