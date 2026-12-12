<script setup lang="ts">
// One numbered step of a setup guide: the number, a one-line instruction,
// and whatever the step needs below it (a field to copy, a form, a note).
defineProps<{ n: number; title: string }>()
</script>

<template>
  <li class="flex gap-3">
    <span
      class="flex h-[24px] w-[24px] flex-none items-center justify-center rounded-full text-[12px] font-bold"
      style="background: var(--accent-soft); color: var(--accent-soft-ink)"
      aria-hidden="true"
      >{{ n }}</span
    >
    <div class="min-w-0 flex-1 pt-[2px]">
      <div class="text-[13.5px] font-semibold leading-[1.45]" style="color: var(--ink)">{{ title }}</div>
      <div v-if="$slots.default" class="mt-[10px]"><slot /></div>
    </div>
  </li>
</template>
