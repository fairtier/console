<script setup lang="ts">
// The guided sql_database (PostgreSQL) form: which tables to load and which
// backend reads them. Multi-root, as a direct child of SourceCard's grid.
//
// The connection is not here. Host, port, database, user, password and
// sslmode are all one credential — the connection_string — so they live in
// CredentialsCard (PostgresConnectionForm), under its "stored encrypted"
// header, where blank meaning "keep" is said once for all of them.
//
// Mirrors postgres.isGuidable (src/lib/pipelineSources/postgres.ts): a config
// with tables_config, chunk_size or any other key opens in the JSON editor.
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { SQL_BACKENDS, type PipelineForm } from '../../../lib/pipelineSources'
import Icon from '../../ui/Icon.vue'
import Select from '../../ui/Select.vue'

const props = defineProps<{
    form: PipelineForm
    fieldErrors: Record<string, string>
}>()

const { t } = useI18n()
const k = (key: string) => t(`pipelinesUi.wizard.configure.postgres.${key}`)

const tableDraft = ref('')

function addTable() {
    const v = tableDraft.value.trim()
    if (v && !props.form.sqlTables.includes(v)) props.form.sqlTables.push(v)
    tableDraft.value = ''
}
function removeTable(name: string) {
    props.form.sqlTables = props.form.sqlTables.filter((x) => x !== name)
}

// '' is a saved config with no backend: offered as itself so opening the
// pipeline does not write a value nobody chose.
const backends = computed(() => [
    ...(props.form.sqlBackend === '' ? [{ value: '', label: k('backendUnset') }] : []),
    ...SQL_BACKENDS.map((b) => ({ value: b, label: k(`backends.${b}`) })),
])
</script>

<template>
    <div class="col-span-full">
        <label class="mb-1.5 block text-[12.5px] font-semibold" style="color: var(--ink-2)">
            {{ k('tables') }}
        </label>
        <div class="flex flex-wrap items-center gap-2">
            <span
                v-for="name in form.sqlTables"
                :key="name"
                class="flex items-center gap-[7px] rounded-[9px] px-[11px] py-[7px] font-mono text-[13px] font-medium"
                style="background: var(--accent-soft); color: var(--accent-soft-ink)"
            >
                {{ name }}
                <button
                    type="button"
                    class="flex cursor-pointer border-none bg-transparent p-0 opacity-60"
                    style="color: inherit"
                    :aria-label="`${t('common.delete')} ${name}`"
                    @click="removeTable(name)"
                >
                    <Icon name="x" :size="13" />
                </button>
            </span>
            <input
                v-model="tableDraft"
                :placeholder="k('tablePlaceholder')"
                class="h-9 w-[170px] rounded-[9px] border px-[11px] font-mono text-[13px] outline-none"
                style="background: var(--surface-2); border-color: var(--line); color: var(--ink)"
                @keydown.enter.prevent="addTable"
            />
            <button
                type="button"
                class="cursor-pointer rounded-[9px] border border-dashed bg-transparent px-[11px] py-[7px] font-sans text-[13px]"
                style="border-color: var(--line); color: var(--ink-3)"
                @click="addTable"
            >
                + {{ k('addTable') }}
            </button>
        </div>
        <p class="mt-1.5 text-xs" style="color: var(--ink-3)">{{ k('tablesHint') }}</p>
        <p v-if="fieldErrors.tables" class="mt-1.5 text-xs" style="color: var(--err)">{{ fieldErrors.tables }}</p>
    </div>

    <div>
        <label class="mb-1.5 block text-[12.5px] font-semibold" style="color: var(--ink-2)">
            {{ k('backend') }}
        </label>
        <Select v-model="form.sqlBackend" :options="backends" :aria-label="k('backend')" />
    </div>
    <p class="col-span-full -mt-1.5 text-xs leading-[1.5]" style="color: var(--ink-3)">{{ k('backendHint') }}</p>
</template>
