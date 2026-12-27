<script setup lang="ts" generic="T extends string">
// A choice of one among a few options, drawn as segments. It is a radio
// group (role="radiogroup", each segment role="radio" with aria-checked), so
// the selection is not told by colour alone, and it moves like one: Tab
// enters at the selected segment, the arrow keys (and Home / End) move the
// selection, Space or Enter selects the focused one. Name the group with
// `aria-labelledby` (its visible label's id) or `aria-label` on the
// component: they fall through to the group.
import { nextTick, ref } from 'vue'

const props = defineProps<{
    options: { value: T; label: string }[]
    /**
     * Fill the available width, splitting it evenly between the options,
     * instead of sizing each to its label. For narrow containers — the sidebar
     * user menu — where content-sized segments would overflow.
     */
    block?: boolean
}>()
const model = defineModel<T>({ required: true })

const root = ref<HTMLElement | null>(null)

// The segment Tab lands on: the selected one, or the first when none is.
function tabStop(i: number): number {
    const selected = props.options.findIndex((o) => o.value === model.value)
    return i === (selected < 0 ? 0 : selected) ? 0 : -1
}

async function moveTo(i: number) {
    const n = props.options.length
    if (n === 0) return
    const next = ((i % n) + n) % n
    model.value = props.options[next]!.value
    await nextTick()
    root.value?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
}

function onKey(e: KeyboardEvent, i: number) {
    let to: number
    switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
            to = i + 1
            break
        case 'ArrowLeft':
        case 'ArrowUp':
            to = i - 1
            break
        case 'Home':
            to = 0
            break
        case 'End':
            to = props.options.length - 1
            break
        default:
            return
    }
    e.preventDefault()
    void moveTo(to)
}
</script>

<template>
    <div
        ref="root"
        role="radiogroup"
        class="flex gap-1 rounded-[10px] border p-[3px]"
        :class="block ? 'w-full' : ''"
        style="background: var(--surface-2); border-color: var(--line)"
    >
        <button
            v-for="(opt, i) in options"
            :key="opt.value"
            type="button"
            role="radio"
            :aria-checked="model === opt.value"
            :tabindex="tabStop(i)"
            class="h-8 truncate rounded-[7px] border-none text-[13px] font-semibold"
            :class="block ? 'min-w-0 flex-1 px-1.5' : 'px-3.5'"
            :style="{
                background: model === opt.value ? 'var(--surface)' : 'transparent',
                color: model === opt.value ? 'var(--ink)' : 'var(--ink-3)',
                boxShadow: model === opt.value ? 'inset 0 0 0 1px var(--line)' : 'none',
                cursor: 'pointer',
            }"
            @click="model = opt.value"
            @keydown="onKey($event, i)"
        >
            {{ opt.label }}
        </button>
    </div>
</template>
