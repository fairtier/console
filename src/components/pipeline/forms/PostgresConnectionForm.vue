<script setup lang="ts">
// The PostgreSQL connection, rendered inside CredentialsCard: host, port,
// database, user and sslmode are the pipeline's config (plaintext in the
// pipeline file, filled in on edit), the password its only credential. They
// sit together because whether the password is needed depends on them: the
// server binds a stored password to all five, so changing any of them on an
// edit asks for it again (postgres.passwordRequired, the same rule).
//
// A pipeline saved with a whole connection_string credential (the shape
// before workspace-api 0.80.0) opens as that: the string is write-only, so
// there is nothing to fill in. It keeps working untouched, and "Convert to
// fields" replaces it, which needs every field, password included.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
    keepsConnectionString,
    passwordRequired,
    PG_SSL_MODES,
    POSTGRES_DEFAULT_PORT,
    type PipelineForm,
} from '../../../lib/pipelineSources'
import Icon from '../../ui/Icon.vue'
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

const ctx = computed(() => ({ keepCredentials: props.isEdit && props.hasStoredCredentials }))
const keepsUrl = computed(() => keepsConnectionString(props.form, ctx.value))
const needsPassword = computed(() => passwordRequired(props.form, ctx.value))
// On an edit whose stored password still fits the connection, a blank
// password is "unchanged"; once a bound field moves, it is asked for.
const passwordAgain = computed(
    () => ctx.value.keepCredentials && props.form.sqlStoredConnection !== null && needsPassword.value,
)

const sslModes = computed(() => [
    { value: '', label: k('sslDefault') },
    ...PG_SSL_MODES.map((m) => ({ value: m, label: m })),
])

function clearConnection() {
    props.form.dbHost = ''
    props.form.dbDatabase = ''
    props.form.dbUser = ''
    props.form.dbPassword = ''
    props.form.dbSslMode = ''
}

function convert() {
    clearConnection()
    props.form.dbPort = POSTGRES_DEFAULT_PORT
    props.form.sqlConvert = true
}

function keepUrl() {
    clearConnection()
    props.form.dbPort = ''
    props.form.sqlConvert = false
}

const input = 'h-10 w-full rounded-[10px] border px-[13px] font-mono text-[13px] outline-none'
const inputStyle = 'background: var(--surface-2); border-color: var(--line); color: var(--ink)'
const labelClass = 'mb-1.5 block text-[12.5px] font-semibold'
</script>

<template>
    <div
        v-if="keepsUrl"
        data-testid="pg-stored-url"
        class="flex items-start gap-[11px] rounded-xl border px-[14px] py-3"
        style="background: var(--inset); border-color: var(--line)"
    >
        <Icon name="lock" :size="16" class="mt-0.5 flex-none" :style="{ color: 'var(--ink-3)' }" />
        <div class="min-w-0 flex-1">
            <div class="text-[13.5px] font-semibold" style="color: var(--ink)">{{ k('storedUrl') }}</div>
            <div class="mt-0.5 text-xs leading-[1.5]" style="color: var(--ink-3)">{{ k('storedUrlHint') }}</div>
        </div>
        <button
            type="button"
            class="inline-flex flex-none cursor-pointer items-center gap-1.5 rounded-[9px] border bg-transparent px-3 py-[7px] text-[12.5px] font-semibold"
            style="border-color: var(--line); color: var(--ink-2)"
            @click="convert"
        >
            {{ k('convert') }}
        </button>
    </div>

    <template v-else>
        <div
            v-if="form.sqlConvert || (ctx.keepCredentials && form.sqlStoredConnection === null)"
            class="mb-3 flex items-center justify-between gap-3 text-xs"
            style="color: var(--ink-3)"
        >
            <span>{{ k('converting') }}</span>
            <button
                type="button"
                class="cursor-pointer border-none bg-transparent p-0 text-xs font-semibold underline"
                style="color: var(--ink-2)"
                @click="keepUrl"
            >
                {{ k('keepUrl') }}
            </button>
        </div>
        <div class="grid grid-cols-2 gap-[14px]">
            <div class="col-span-full flex gap-[14px]">
                <div class="flex-1">
                    <label :class="labelClass" style="color: var(--ink-2)" for="pg-host">{{ d('host') }}</label>
                    <input
                        id="pg-host"
                        v-model="form.dbHost"
                        :placeholder="d('hostPlaceholder')"
                        autocomplete="off"
                        :class="input"
                        :style="inputStyle"
                    />
                </div>
                <div class="w-[110px]">
                    <label :class="labelClass" style="color: var(--ink-2)" for="pg-port">{{ d('port') }}</label>
                    <input
                        id="pg-port"
                        v-model="form.dbPort"
                        :placeholder="POSTGRES_DEFAULT_PORT"
                        autocomplete="off"
                        :class="input"
                        :style="inputStyle"
                    />
                </div>
            </div>
            <div>
                <label :class="labelClass" style="color: var(--ink-2)" for="pg-database">{{ d('database') }}</label>
                <input
                    id="pg-database"
                    v-model="form.dbDatabase"
                    :placeholder="d('databasePlaceholder')"
                    autocomplete="off"
                    :class="input"
                    :style="inputStyle"
                />
            </div>
            <div>
                <label :class="labelClass" style="color: var(--ink-2)" for="pg-user">{{ d('user') }}</label>
                <input
                    id="pg-user"
                    v-model="form.dbUser"
                    :placeholder="d('userPlaceholder')"
                    autocomplete="off"
                    :class="input"
                    :style="inputStyle"
                />
            </div>
            <div>
                <label :class="labelClass" style="color: var(--ink-2)" for="pg-password">{{ d('password') }}</label>
                <input
                    id="pg-password"
                    v-model="form.dbPassword"
                    type="password"
                    autocomplete="new-password"
                    :placeholder="needsPassword ? '' : t('pipelinesUi.wizard.configure.credentialsKeep')"
                    :class="input"
                    :style="inputStyle"
                />
                <p
                    v-if="passwordAgain"
                    data-testid="pg-password-again"
                    class="mt-1.5 text-xs"
                    style="color: var(--warn-ink)"
                >
                    {{ k('passwordAgain') }}
                </p>
            </div>
            <div>
                <label :class="labelClass" style="color: var(--ink-2)">{{ k('sslmode') }}</label>
                <Select v-model="form.dbSslMode" :options="sslModes" :aria-label="k('sslmode')" />
            </div>
        </div>
        <p class="mt-2 text-xs leading-[1.5]" style="color: var(--ink-3)">{{ d('passwordHint') }}</p>
    </template>
    <!-- The server's refusal of a connection field or the password has no
         field of its own; formFieldFor sends them all here. -->
    <p v-if="fieldErrors.credentialsRaw" class="mt-1.5 text-xs" style="color: var(--err)">
        {{ fieldErrors.credentialsRaw }}
    </p>
</template>
