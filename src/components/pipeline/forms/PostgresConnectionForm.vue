<script setup lang="ts">
// The PostgreSQL connection, rendered inside CredentialsCard because all of it
// is the credential: postgres.packCredentials turns these six fields into one
// `connection_string`, stored encrypted and never shown again.
//
// So on edit every field is blank and the card's "leave empty to keep" holds
// for the set: typing any of them replaces the stored connection, which is why
// postgres.formErrors then asks for all of it (see src/lib/pipelineSources/
// postgres.ts for why nothing of the connection can live in the config).
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { connectionTyped, PG_SSL_MODES, POSTGRES_DEFAULT_PORT, type PipelineForm } from '../../../lib/pipelineSources'
import Select from '../../ui/Select.vue'

const props = defineProps<{
    form: PipelineForm
    fieldErrors: Record<string, string>
    isEdit: boolean
    hasStoredCredentials: boolean
}>()

const { t } = useI18n()
const k = (key: string) => t(`pipelinesUi.wizard.configure.postgres.${key}`)
const d = (key: string) => t(`pipelinesUi.wizard.configure.duckdb.${key}`)

// On an edit that keeps a connection, a blank field is "unchanged", not empty
// — until something is typed: the connection is then being replaced, and a
// blank port means 5432 again.
const keeping = computed(() => props.isEdit && props.hasStoredCredentials && !connectionTyped(props.form))
const ph = (fallback: string) => (keeping.value ? t('pipelinesUi.wizard.configure.credentialsKeep') : fallback)

const sslModes = computed(() => [
    { value: '', label: keeping.value ? t('pipelinesUi.wizard.configure.credentialsKeep') : k('sslDefault') },
    ...PG_SSL_MODES.map((m) => ({ value: m, label: m })),
])

const input = 'h-10 w-full rounded-[10px] border px-[13px] font-mono text-[13px] outline-none'
const inputStyle = 'background: var(--surface-2); border-color: var(--line); color: var(--ink)'
const labelClass = 'mb-1.5 block text-[12.5px] font-semibold'
</script>

<template>
    <div class="grid grid-cols-2 gap-[14px]">
        <div class="col-span-full flex gap-[14px]">
            <div class="flex-1">
                <label :class="labelClass" style="color: var(--ink-2)" for="pg-host">{{ d('host') }}</label>
                <input id="pg-host" v-model="form.dbHost" :placeholder="ph(d('hostPlaceholder'))" autocomplete="off" :class="input" :style="inputStyle" />
            </div>
            <div class="w-[110px]">
                <label :class="labelClass" style="color: var(--ink-2)" for="pg-port">{{ d('port') }}</label>
                <input id="pg-port" v-model="form.dbPort" :placeholder="ph(POSTGRES_DEFAULT_PORT)" autocomplete="off" :class="input" :style="inputStyle" />
            </div>
        </div>
        <div>
            <label :class="labelClass" style="color: var(--ink-2)" for="pg-database">{{ d('database') }}</label>
            <input id="pg-database" v-model="form.dbDatabase" :placeholder="ph(d('databasePlaceholder'))" autocomplete="off" :class="input" :style="inputStyle" />
        </div>
        <div>
            <label :class="labelClass" style="color: var(--ink-2)" for="pg-user">{{ d('user') }}</label>
            <input id="pg-user" v-model="form.dbUser" :placeholder="ph(d('userPlaceholder'))" autocomplete="off" :class="input" :style="inputStyle" />
        </div>
        <div>
            <label :class="labelClass" style="color: var(--ink-2)" for="pg-password">{{ d('password') }}</label>
            <input
                id="pg-password"
                v-model="form.dbPassword"
                type="password"
                autocomplete="new-password"
                :placeholder="ph('')"
                :class="input"
                :style="inputStyle"
            />
        </div>
        <div>
            <label :class="labelClass" style="color: var(--ink-2)">{{ k('sslmode') }}</label>
            <Select v-model="form.dbSslMode" :options="sslModes" :aria-label="k('sslmode')" />
        </div>
    </div>
    <p class="mt-2 text-xs leading-[1.5]" style="color: var(--ink-3)">{{ k('connectionHint') }}</p>
    <!-- The server's refusal of the URL (a dialect, a driver) has no field of
         its own; formFieldFor sends connection_string here. -->
    <p v-if="fieldErrors.credentialsRaw" class="mt-1.5 text-xs" style="color: var(--err)">
        {{ fieldErrors.credentialsRaw }}
    </p>
</template>
