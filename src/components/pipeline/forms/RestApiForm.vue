<script setup lang="ts">
// The guided rest_api form: a view over a dlt RESTAPIConfig. Multi-root on
// purpose: its fields are direct children of SourceCard's grid.
//
// What this form can represent is what restApi.isGuidable accepts
// (src/lib/pipelineSources/restApi.ts). A config carrying anything more opens
// in the JSON editor instead — the two are one decision, so change them
// together.
//
// No secret is typed here. An auth type writes a `{"$secret": <name>}`
// reference into the config; the Credentials card below asks for its value.
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
    DEFAULT_AUTH_SECRET,
    newRestResource,
    PAGINATOR_FIELDS,
    PAGINATOR_TYPES,
    type PipelineForm,
    type RestAuthType,
    type RestPaginatorType,
} from '../../../lib/pipelineSources'
import Icon from '../../ui/Icon.vue'
import Select from '../../ui/Select.vue'

const props = defineProps<{
    form: PipelineForm
    fieldErrors: Record<string, string>
}>()

const { t } = useI18n()
const k = (key: string) => t(`pipelinesUi.wizard.configure.rest.${key}`)

const authTypes = computed(() =>
    (['none', 'bearer', 'api_key', 'http_basic'] as RestAuthType[]).map((value) => ({
        value,
        label: k(`auth.${value}`),
    })),
)
const locations = computed(() => [
    { value: 'header' as const, label: k('apiKeyLocations.header') },
    { value: 'query' as const, label: k('apiKeyLocations.query') },
])
const paginatorTypes = computed(() => PAGINATOR_TYPES.map((value) => ({ value, label: k(`paginator.${value}`) })))
const paginatorFields = computed(() =>
    props.form.rest.paginatorType ? PAGINATOR_FIELDS[props.form.rest.paginatorType] : [],
)

// A newly chosen auth type refers to its conventional secret name. Choosing
// is an event, not a watched value: a loaded config keeps the name it has.
function selectAuth(type: RestAuthType) {
    props.form.rest.authType = type
    props.form.rest.authSecret = type === 'none' ? '' : DEFAULT_AUTH_SECRET[type]
}

// A new paginator starts from its own fields, not the last one's: offset's
// `limit` means nothing to a cursor.
function selectPaginator(type: RestPaginatorType) {
    props.form.rest.paginatorType = type
    props.form.rest.paginatorParams = {}
}

const resourceDraft = ref('')

function addResource() {
    const v = resourceDraft.value.trim()
    if (v && !props.form.rest.resources.some((x) => x.name === v)) {
        props.form.rest.resources.push(newRestResource(v))
    }
    resourceDraft.value = ''
}
function removeResource(i: number) {
    props.form.rest.resources.splice(i, 1)
}

const inputClass = 'h-10 w-full rounded-[10px] border px-[13px] font-mono text-[13px] outline-none'
const inputStyle = 'background: var(--surface-2); border-color: var(--line); color: var(--ink)'
const smallInputClass = 'h-8 w-full min-w-0 rounded-[8px] border px-2.5 font-mono text-[12.5px] outline-none'
</script>

<template>
    <div class="col-span-full">
        <label class="mb-1.5 block text-[12.5px] font-semibold" style="color: var(--ink-2)">
            {{ t('pipelinesUi.wizard.configure.baseUrl') }}
        </label>
        <input
            v-model="form.rest.baseUrl"
            :placeholder="t('pipelinesUi.wizard.configure.baseUrlPlaceholder')"
            :class="inputClass"
            :style="inputStyle"
        />
        <p v-if="fieldErrors.baseUrl" class="mt-1.5 text-xs" style="color: var(--err)">{{ fieldErrors.baseUrl }}</p>
    </div>

    <!-- Auth -->
    <div>
        <label class="mb-1.5 block text-[12.5px] font-semibold" style="color: var(--ink-2)">
            {{ t('pipelinesUi.wizard.configure.authMethod') }}
        </label>
        <Select
            :model-value="form.rest.authType"
            :options="authTypes"
            :aria-label="t('pipelinesUi.wizard.configure.authMethod')"
            @update:model-value="selectAuth"
        />
    </div>
    <div v-if="form.rest.authType === 'http_basic'">
        <label class="mb-1.5 block text-[12.5px] font-semibold" style="color: var(--ink-2)">
            {{ k('username') }}
        </label>
        <input v-model="form.rest.basicUsername" autocomplete="off" :class="inputClass" :style="inputStyle" />
    </div>
    <div v-else-if="form.rest.authType === 'api_key'" class="flex gap-[10px]">
        <div class="min-w-0 flex-1">
            <label class="mb-1.5 block text-[12.5px] font-semibold" style="color: var(--ink-2)">
                {{ k('apiKeyName') }}
            </label>
            <input
                v-model="form.rest.apiKeyName"
                placeholder="Authorization"
                :class="inputClass"
                :style="inputStyle"
            />
        </div>
        <div class="w-[130px]">
            <label class="mb-1.5 block text-[12.5px] font-semibold" style="color: var(--ink-2)">
                {{ k('apiKeyLocation') }}
            </label>
            <Select v-model="form.rest.apiKeyLocation" :options="locations" :aria-label="k('apiKeyLocation')" />
        </div>
    </div>
    <div v-else></div>
    <p v-if="form.rest.authType !== 'none'" class="col-span-full -mt-1.5 text-xs leading-[1.5]" style="color: var(--ink-3)">
        {{ k('secretHint') }}
    </p>
    <p v-if="fieldErrors.auth" class="col-span-full -mt-1.5 text-xs" style="color: var(--err)">{{ fieldErrors.auth }}</p>

    <!-- Pagination: never preselected — see restApi.ts. -->
    <div class="col-span-full">
        <label class="mb-1.5 block text-[12.5px] font-semibold" style="color: var(--ink-2)">
            {{ t('pipelinesUi.wizard.configure.pagination') }}
        </label>
        <Select
            :model-value="form.rest.paginatorType"
            :options="paginatorTypes"
            :placeholder="k('paginatorChoose')"
            :aria-label="t('pipelinesUi.wizard.configure.pagination')"
            @update:model-value="selectPaginator"
        />
        <p v-if="form.rest.paginatorType" class="mt-1.5 text-xs leading-[1.5]" style="color: var(--ink-3)">
            {{ k(`paginatorHelp.${form.rest.paginatorType}`) }}
        </p>
        <div v-if="paginatorFields.length" class="mt-2.5 grid grid-cols-2 gap-[10px]">
            <div v-for="f in paginatorFields" :key="f.key">
                <label class="mb-1 block text-[11.5px] font-semibold" style="color: var(--ink-2)">
                    {{ k(`paginatorFields.${f.key}`) }}
                </label>
                <input
                    v-model="form.rest.paginatorParams[f.key]"
                    :placeholder="f.kind === 'total' ? k('totalPathNone') : (f.placeholder ?? '')"
                    :inputmode="f.kind === 'int' ? 'numeric' : undefined"
                    :class="smallInputClass"
                    :style="inputStyle"
                />
            </div>
        </div>
        <p v-if="paginatorFields.some((f) => f.kind === 'total')" class="mt-1.5 text-xs leading-[1.5]" style="color: var(--ink-3)">
            {{ k('totalPathHint') }}
        </p>
        <p v-if="fieldErrors.paginator" class="mt-1.5 text-xs" style="color: var(--err)">{{ fieldErrors.paginator }}</p>
    </div>

    <!-- Resources -->
    <div class="col-span-full">
        <label class="mb-1.5 block text-[12.5px] font-semibold" style="color: var(--ink-2)">
            {{ t('pipelinesUi.wizard.configure.resources') }}
        </label>
        <div v-if="form.rest.resources.length" class="mb-2 overflow-hidden rounded-[10px] border" style="border-color: var(--line)">
            <div
                class="grid grid-cols-[1fr_1.4fr_1fr_1fr_24px] gap-2 border-b px-[13px] py-[7px] text-[11.5px] font-semibold"
                style="border-color: var(--line); color: var(--ink-3)"
            >
                <span>{{ k('resourceName') }}</span>
                <span>{{ k('resourcePath') }}</span>
                <span>{{ k('dataSelector') }}</span>
                <span>{{ k('primaryKey') }}</span>
                <span></span>
            </div>
            <div
                v-for="(r, i) in form.rest.resources"
                :key="i"
                class="grid grid-cols-[1fr_1.4fr_1fr_1fr_24px] items-center gap-2 border-b px-[13px] py-[7px] last:border-b-0"
                style="border-color: var(--line)"
            >
                <input v-model="r.name" :aria-label="k('resourceName')" :class="smallInputClass" :style="inputStyle" />
                <input v-model="r.path" :aria-label="k('resourcePath')" :class="smallInputClass" :style="inputStyle" />
                <input
                    v-model="r.dataSelector"
                    :aria-label="k('dataSelector')"
                    :placeholder="k('dataSelectorPlaceholder')"
                    :class="smallInputClass"
                    :style="inputStyle"
                />
                <input
                    v-model="r.primaryKey"
                    :aria-label="k('primaryKey')"
                    :placeholder="k('primaryKeyPlaceholder')"
                    :class="smallInputClass"
                    :style="inputStyle"
                />
                <button
                    type="button"
                    class="flex cursor-pointer items-center border-none bg-transparent p-1 opacity-60"
                    style="color: var(--ink-3)"
                    :aria-label="t('common.delete')"
                    @click="removeResource(i)"
                >
                    <Icon name="x" :size="14" />
                </button>
            </div>
        </div>
        <div class="flex items-center gap-2">
            <input
                v-model="resourceDraft"
                :placeholder="t('pipelinesUi.wizard.configure.resourcePlaceholder')"
                class="h-9 w-[180px] rounded-[9px] border px-[11px] font-mono text-[13px] outline-none"
                :style="inputStyle"
                @keydown.enter.prevent="addResource"
            />
            <button
                type="button"
                class="cursor-pointer rounded-[9px] border border-dashed bg-transparent px-[11px] py-[7px] font-sans text-[13px]"
                style="border-color: var(--line); color: var(--ink-3)"
                @click="addResource"
            >
                + {{ t('pipelinesUi.wizard.configure.addResource') }}
            </button>
        </div>
        <p class="mt-1.5 text-xs leading-[1.5]" style="color: var(--ink-3)">{{ k('resourcesHint') }}</p>
        <p v-if="fieldErrors.resources" class="mt-1.5 text-xs" style="color: var(--err)">
            {{ fieldErrors.resources }}
        </p>
    </div>
</template>
