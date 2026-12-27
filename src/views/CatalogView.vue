<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useWorkspaceStore } from '../stores/workspace'
import { runtimeConfig } from '../config/runtime'
import { warehouseClient } from '../api'
import { displayNameRefused, errorMessage, versionConflict } from '../api/errors'
import { displayNameRefusedLocally } from '../lib/displayName'
import type { Warehouse } from '../api/gen/warehouse_pb'
import type { S3Config } from '../api/gen/warehouse_pb'
import { StorageProvider, CredentialDelegationMode } from '../api/gen/warehouse_pb'
import { useToast } from '../composables/useToast'
import Icon from '../components/ui/Icon.vue'
import Select from '../components/ui/Select.vue'
import SecretField from '../components/ui/SecretField.vue'
import CodeSnippet from '../components/ui/CodeSnippet.vue'
import Spinner from '../components/ui/Spinner.vue'
import ActivityFeed from '../components/activity/ActivityFeed.vue'
import { useAuditTrail } from '../composables/useAuditTrail'
import { ConnectError, Code } from '@connectrpc/connect'
import { deriveResourceName, isValidResourceName } from '../lib/pipelineName'

const { t } = useI18n()
const customerStore = useWorkspaceStore()
const toast = useToast()

const loading = ref(true)
const loadError = ref(false)
const warehouses = ref<Warehouse[]>([])

const whCreating = ref(false)
// A warehouse has a display name (the label) and a name (the API's slug):
// the name the catalog and every query engine attach it under, fixed once
// created. The name derives from the display name until typed, as the
// server derives it; the server stays the judge and adds -2 … when taken.
const whDisplayName = ref('')
const whName = ref('')
const whNameTouched = ref(false)
const whNameError = ref('')
const creating = ref(false)
// The server's refusal of the display name (spaces around it).
const whDisplayNameError = ref('')
function onWhDisplayNameInput(value: string) {
    whDisplayName.value = value
    whDisplayNameError.value = ''
    if (!whNameTouched.value) whName.value = deriveResourceName(value)
}
function onWhNameInput(value: string) {
    whName.value = value.trim().toLowerCase()
    whNameTouched.value = whName.value !== ''
    whNameError.value = ''
}
const whNameInvalid = computed(() => !!whName.value && !isValidResourceName(whName.value))
const whCanCreate = computed(() => (!!whDisplayName.value.trim() || !!whName.value) && !whNameInvalid.value)

/** What a person sees: the display name, else (an older plane) the name. */
function warehouseLabel(w: Warehouse): string {
    return w.displayName || w.slug || w.name
}
function warehouseSlug(w: Warehouse): string {
    return w.slug || w.name
}

// Renaming changes the display name only.
const whRenamingId = ref('')
const whRenameValue = ref('')
const whRenaming = ref(false)
const canRenameWarehouses = computed(() => warehouses.value.some((w) => !!w.slug))
// The warehouse whose activity is shown under its row (audit trail, by slug).
const whActivityId = ref('')
// The clock buttons only where the trail is served (useAuditTrail).
const trail = useAuditTrail()
// The version the rename started from (see GoogleConnectionsCard).
const whRenameVersion = ref('')
// The server's refusal of a name (spaces around it), shown under its input.
const whRenameError = ref('')
watch(whRenameValue, () => (whRenameError.value = ''))
function startWhRename(w: Warehouse) {
    whRenamingId.value = w.id
    whRenameVersion.value = w.version
    whRenameValue.value = warehouseLabel(w)
}
function cancelWhRename() {
    whRenamingId.value = ''
    whRenameValue.value = ''
}
async function saveWhRename(w: Warehouse) {
    const value = whRenameValue.value.trim()
    if (whRenaming.value || !value) return
    if (value === warehouseLabel(w)) {
        cancelWhRename()
        return
    }
    if (displayNameRefusedLocally(value)) {
        whRenameError.value = t('common.displayNameSpaces')
        return
    }
    whRenaming.value = true
    try {
        await warehouseClient.updateWarehouse({ id: w.id, displayName: value, slug: warehouseSlug(w), expectedVersion: whRenameVersion.value })
        const resp = await warehouseClient.listWarehouses({})
        warehouses.value = resp.warehouses ?? []
        cancelWhRename()
        toast.success(t('catalog.warehouses.renamed'))
    } catch (err) {
        // Renamed meanwhile: show the name it has now.
        if (versionConflict(err)) {
            void warehouseClient.listWarehouses({}).then((r) => (warehouses.value = r.warehouses ?? []), () => {})
            cancelWhRename()
        }
        if (displayNameRefused(err)) whRenameError.value = t('common.displayNameSpaces')
        else toast.error(errorMessage(err, t('catalog.warehouses.renameError')))
    } finally {
        whRenaming.value = false
    }
}

// --- B6: optional per-warehouse custom storage. When the advanced section is
// left collapsed, the warehouse inherits the workspace's effective storage.
type WhProvider = 'cloudflare-r2' | 'aws' | 's3-compat'
const whAdvanced = ref(false)
const whStorage = ref({
    provider: 'cloudflare-r2' as WhProvider,
    bucket: '',
    region: '',
    endpoint: '',
    cloudflareAccountId: '',
    accessKeyId: '',
    secretAccessKey: '',
    credMode: 'vended' as 'vended' | 'remote-signing' | 'none',
})

const whProviderOptions: { value: WhProvider; label: string }[] = [
    { value: 'cloudflare-r2', label: t('catalog.warehouses.advanced.providerR2') },
    { value: 'aws', label: t('catalog.warehouses.advanced.providerAWS') },
    { value: 's3-compat', label: t('catalog.warehouses.advanced.providerS3Compat') },
]
const whCredModeOptions: { value: 'vended' | 'remote-signing' | 'none'; label: string }[] = [
    { value: 'vended', label: t('storage.form.credModeVended') },
    { value: 'remote-signing', label: t('storage.form.credModeRemoteSigning') },
    { value: 'none', label: t('storage.form.credModeNone') },
]

const whProviderToProto: Record<WhProvider, StorageProvider> = {
    'cloudflare-r2': StorageProvider.CLOUDFLARE_R2,
    'aws': StorageProvider.AWS,
    's3-compat': StorageProvider.S3_COMPAT,
}
const whCredModeToProto: Record<string, CredentialDelegationMode> = {
    'vended': CredentialDelegationMode.VENDED,
    'remote-signing': CredentialDelegationMode.REMOTE_SIGNING,
    'none': CredentialDelegationMode.NONE,
}

const whIsR2 = computed(() => whStorage.value.provider === 'cloudflare-r2')
const whIsS3Compat = computed(() => whStorage.value.provider === 's3-compat')

// Minimum fields needed before the advanced storage config is submittable.
const whStorageValid = computed(() => {
    if (!whAdvanced.value) return true
    const s = whStorage.value
    if (!s.bucket.trim() || !s.accessKeyId.trim() || !s.secretAccessKey.trim()) return false
    if (whIsR2.value && !s.cloudflareAccountId.trim()) return false
    if (whIsS3Compat.value && !s.endpoint.trim()) return false
    if (!whIsR2.value && !s.region.trim()) return false
    return true
})

function resetWhStorage() {
    whAdvanced.value = false
    whStorage.value = {
        provider: 'cloudflare-r2',
        bucket: '',
        region: '',
        endpoint: '',
        cloudflareAccountId: '',
        accessKeyId: '',
        secretAccessKey: '',
        credMode: 'vended',
    }
}

function buildWhS3(): S3Config {
    const s = whStorage.value
    return {
        bucket: s.bucket.trim(),
        keyPrefix: '',
        endpoint: s.endpoint.trim(),
        region: s.region.trim(),
        accessKeyId: s.accessKeyId.trim(),
        secretAccessKey: s.secretAccessKey,
        cloudflareAccountId: whIsR2.value ? s.cloudflareAccountId.trim() : '',
        cloudflareApiToken: '',
        credentialDelegationMode: whCredModeToProto[s.credMode] ?? CredentialDelegationMode.VENDED,
        storageProvider: whProviderToProto[s.provider],
        assumeRoleArn: '',
        storageMode: 'custom',
    } as S3Config
}

const conn = computed(() => customerStore.connectionDetails)

// --- connection snippet strings ---
const catalogUrl = computed(() => conn.value?.lakekeeperUrl ?? '')
const warehouseName = computed(() => conn.value?.lakekeeperWarehouse ?? '')
// The bootstrap document may not carry the catalog endpoint (see
// stores/workspace.ts); without it the connection card and the connect
// snippets would render blank fields, so both fall back to their
// "not ready" branches instead.
const connReady = computed(() => !!catalogUrl.value && !!warehouseName.value)
// The OAuth token endpoint is the workspace Casdoor's — derived from the
// runtime config rather than delivered by anyone.
const tokenEndpoint = computed(() => {
    const auth = runtimeConfig().authUrl
    return auth ? `${auth}/api/login/oauth/access_token` : ''
})

const duckdbSnippet = computed(() =>
    `INSTALL iceberg;
LOAD iceberg;

CREATE SECRET iceberg_secret (
    TYPE iceberg,
    TOKEN 'YOUR_TOKEN'
);

ATTACH '${warehouseName.value}' AS iceberg_catalog (
    TYPE iceberg,
    SECRET iceberg_secret,
    ENDPOINT '${catalogUrl.value}/catalog'
);`,
)

const pythonSnippet = computed(() =>
    `import os
from pyiceberg.catalog.rest import RestCatalog
from pyiceberg.io.pyarrow import PyArrowFileIO

catalog = RestCatalog(
    name="fairtier",
    uri="${catalogUrl.value}/catalog",
    warehouse="${warehouseName.value}",
    credential="YOUR_CLIENT_ID:YOUR_CLIENT_SECRET",
    **{"oauth2-server-uri": "${tokenEndpoint.value}"},
)`,
)

const goSnippet = computed(() =>
    `package main

import (
	"context"
	"log"
	"net/url"

	"github.com/apache/iceberg-go/catalog/rest"
)

func main() {
	ctx := context.Background()
	authURL, _ := url.Parse("${tokenEndpoint.value}")

	cat, err := rest.NewCatalog(ctx, "fairtier",
		"${catalogUrl.value}/catalog",
		rest.WithAuthURI(authURL),
		rest.WithCredential("YOUR_CLIENT_ID:YOUR_CLIENT_SECRET"),
		rest.WithWarehouseLocation("${warehouseName.value}"),
	)
	if err != nil {
		log.Fatal(err)
	}
	_ = cat
}`,
)

type Tab = 'duckdb' | 'python' | 'go'
const activeTab = ref<Tab>('duckdb')

const snippet = computed(() => {
    switch (activeTab.value) {
        case 'python':
            return { code: pythonSnippet.value, file: 'connect.py' }
        case 'go':
            return { code: goSnippet.value, file: 'main.go' }
        default:
            return { code: duckdbSnippet.value, file: 'connect.sql' }
    }
})

function tabStyle(tab: Tab) {
    const on = activeTab.value === tab
    return {
        border: `1px solid ${on ? 'var(--accent)' : 'var(--line)'}`,
        background: on ? 'var(--accent-soft)' : 'var(--surface-2)',
        color: on ? 'var(--accent-soft-ink)' : 'var(--ink-2)',
    }
}

function toggleWhCreate() {
    whCreating.value = !whCreating.value
    if (!whCreating.value) {
        resetWhNames()
        resetWhStorage()
    }
}

function resetWhNames() {
    whDisplayName.value = ''
    whName.value = ''
    whNameTouched.value = false
    whNameError.value = ''
    whDisplayNameError.value = ''
}

async function createWarehouse() {
    if (!whCanCreate.value || creating.value || !whStorageValid.value) return
    // Only a name the user typed; a proposed one is the server's to derive,
    // which also makes it free (-2 …). `name` is the slug on this message,
    // so it carries the same value.
    const slug = whNameTouched.value ? whName.value : ''
    if (displayNameRefusedLocally(whDisplayName.value.trim())) {
        whDisplayNameError.value = t('common.displayNameSpaces')
        return
    }
    creating.value = true
    try {
        await warehouseClient.createWarehouse({
            name: slug,
            slug,
            displayName: whDisplayName.value.trim(),
            // Omit s3 to inherit the workspace's effective storage.
            ...(whAdvanced.value ? { s3: buildWhS3() } : {}),
        })
        const list = await warehouseClient.listWarehouses({})
        warehouses.value = list.warehouses ?? []
        resetWhNames()
        whCreating.value = false
        resetWhStorage()
        toast.success(t('catalog.warehouses.created'))
    } catch (err) {
        if (err instanceof ConnectError && err.code === Code.AlreadyExists && whNameTouched.value) {
            whNameError.value = t('catalog.warehouses.nameTaken')
            return
        }
        if (displayNameRefused(err)) {
            whDisplayNameError.value = t('common.displayNameSpaces')
            return
        }
        toast.error(errorMessage(err, t('catalog.warehouses.createError')))
    } finally {
        creating.value = false
    }
}

onMounted(async () => {
    await customerStore.ensureLoaded()
    if (customerStore.isReady) {
        try {
            const resp = await warehouseClient.listWarehouses({})
            warehouses.value = resp.warehouses ?? []
        } catch {
            loadError.value = true
        }
    }
    loading.value = false
})
</script>

<template>
    <div class="mx-auto px-[34px] pb-20 pt-[34px]" style="max-width:1080px">
        <div class="mb-[22px]">
            <h1 class="m-0 mb-[5px] text-[25px] font-bold tracking-[-.02em]">{{ t('catalog.title') }}</h1>
            <div class="text-[13.5px] text-ink-2">{{ t('catalog.subtitle') }}</div>
        </div>

        <div v-if="loading" class="flex items-center justify-center py-24 text-ink-3">
            <Spinner :size="24" />
        </div>

        <template v-else>
            <!-- connection details -->
            <div class="mb-[18px] overflow-hidden rounded-2xl border" style="background:var(--surface); border-color:var(--line); box-shadow:var(--shadow)">
                <div class="flex items-center gap-[9px] p-[16px_20px_4px]">
                    <Icon name="link" :size="17" :style="{ color: 'var(--accent)' }" />
                    <div class="text-[15px] font-bold">{{ t('catalog.connection.title') }}</div>
                    <span class="ml-1.5 text-[11.5px] text-ink-3">{{ t('catalog.connection.hint') }}</span>
                </div>
                <div class="p-[12px_20px_18px]">
                    <template v-if="conn && connReady">
                        <SecretField :label="t('catalog.connection.catalogUrl')" :value="conn.lakekeeperUrl" />
                        <SecretField :label="t('catalog.connection.warehouse')" :value="conn.lakekeeperWarehouse" />
                        <SecretField v-if="conn.customerDomain" :label="t('catalog.connection.domain')" :value="conn.customerDomain" />
                        <SecretField v-if="tokenEndpoint" :label="t('catalog.connection.tokenEndpoint')" :value="tokenEndpoint" />
                    </template>
                    <div v-else class="text-[13px] text-ink-3">{{ t('catalog.connection.notReady') }}</div>
                </div>
            </div>

            <div class="grid grid-cols-2 gap-[18px]">
                <!-- warehouses -->
                <div class="overflow-hidden rounded-2xl border" style="background:var(--surface); border-color:var(--line); box-shadow:var(--shadow)">
                    <div class="flex items-center justify-between p-[16px_18px_12px]">
                        <div class="text-[15px] font-bold">{{ t('catalog.warehouses.title') }}</div>
                        <button
                            type="button"
                            class="flex h-8 items-center gap-1.5 rounded-[9px] border bg-surface-2 px-[11px] text-[12.5px] font-semibold text-ink-2 hover:border-accent hover:text-accent"
                            style="border-color:var(--line)"
                            @click="toggleWhCreate"
                        >
                            <Icon name="plus" :size="14" />
                            {{ t('catalog.warehouses.create') }}
                        </button>
                    </div>

                    <div
                        v-if="whCreating"
                        class="mx-[18px] mb-[14px] rounded-xl border p-[14px]"
                        style="background:var(--surface-2); border-color:var(--line)"
                    >
                        <label class="mb-1.5 block text-[12px] font-semibold text-ink-2">{{ t('catalog.warehouses.displayNameLabel') }}</label>
                        <input
                            :value="whDisplayName"
                            data-testid="warehouse-display-name"
                            :placeholder="t('catalog.warehouses.displayNamePlaceholder')"
                            :aria-invalid="!!whDisplayNameError"
                            :aria-describedby="whDisplayNameError ? 'warehouse-display-name-error' : undefined"
                            class="h-[38px] w-full rounded-[9px] border px-3 text-[13px] text-ink outline-none focus:border-accent"
                            :style="{ background: 'var(--surface)', borderColor: whDisplayNameError ? 'var(--err)' : 'var(--line)' }"
                            @input="onWhDisplayNameInput(($event.target as HTMLInputElement).value)"
                            @keyup.enter="createWarehouse"
                        />
                        <div v-if="whDisplayNameError" id="warehouse-display-name-error" role="alert" data-testid="warehouse-display-name-error" class="mt-[7px] text-[11.5px] text-err">{{ whDisplayNameError }}</div>
                        <label class="mb-1.5 mt-3 block text-[12px] font-semibold text-ink-2">{{ t('catalog.warehouses.nameLabel') }}</label>
                        <input
                            :value="whName"
                            data-testid="warehouse-slug"
                            :placeholder="t('catalog.warehouses.namePlaceholder')"
                            class="h-[38px] w-full rounded-[9px] border px-3 font-mono text-[13px] text-ink outline-none focus:border-accent"
                            :style="{ background: 'var(--surface)', borderColor: whNameInvalid || whNameError ? 'var(--err)' : 'var(--line)' }"
                            @input="onWhNameInput(($event.target as HTMLInputElement).value)"
                            @keyup.enter="createWarehouse"
                        />
                        <div class="mt-[7px] text-[11.5px]" :class="whNameInvalid || whNameError ? 'text-err' : 'text-ink-3'">
                            {{ whNameError || (whNameInvalid ? t('catalog.warehouses.nameInvalid') : t('catalog.warehouses.nameHelp')) }}
                        </div>

                        <!-- B6: advanced per-warehouse custom storage -->
                        <button
                            type="button"
                            class="mt-3 flex items-center gap-1.5 text-[12px] font-semibold text-ink-2 hover:text-accent"
                            @click="whAdvanced = !whAdvanced"
                        >
                            <Icon :name="whAdvanced ? 'chevronDown' : 'chevronRight'" :size="14" />
                            {{ t('catalog.warehouses.advanced.toggle') }}
                        </button>
                        <div v-if="whAdvanced" class="mt-2 flex flex-col gap-[10px] rounded-[10px] border p-3" style="background:var(--surface); border-color:var(--line)">
                            <div class="text-[11.5px] text-ink-3">{{ t('catalog.warehouses.advanced.help') }}</div>

                            <div>
                                <label class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('catalog.warehouses.advanced.provider') }}</label>
                                <Select v-model="whStorage.provider" :options="whProviderOptions" size="sm" />
                            </div>

                            <div class="grid grid-cols-2 gap-2">
                                <div>
                                    <label class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('catalog.warehouses.advanced.bucket') }}</label>
                                    <input v-model="whStorage.bucket" class="h-[34px] w-full rounded-[9px] border bg-surface-2 px-2 font-mono text-[12.5px] text-ink outline-none focus:border-accent" style="border-color:var(--line)" />
                                </div>
                                <div v-if="!whIsR2">
                                    <label class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('catalog.warehouses.advanced.region') }}</label>
                                    <input v-model="whStorage.region" class="h-[34px] w-full rounded-[9px] border bg-surface-2 px-2 font-mono text-[12.5px] text-ink outline-none focus:border-accent" style="border-color:var(--line)" />
                                </div>
                                <div v-if="whIsR2">
                                    <label class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('catalog.warehouses.advanced.cloudflareAccountId') }}</label>
                                    <input v-model="whStorage.cloudflareAccountId" class="h-[34px] w-full rounded-[9px] border bg-surface-2 px-2 font-mono text-[12.5px] text-ink outline-none focus:border-accent" style="border-color:var(--line)" />
                                </div>
                                <div v-if="whIsS3Compat" class="col-span-2">
                                    <label class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('catalog.warehouses.advanced.endpoint') }}</label>
                                    <input v-model="whStorage.endpoint" placeholder="https://…" class="h-[34px] w-full rounded-[9px] border bg-surface-2 px-2 font-mono text-[12.5px] text-ink outline-none focus:border-accent" style="border-color:var(--line)" />
                                </div>
                                <div>
                                    <label class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('catalog.warehouses.advanced.accessKeyId') }}</label>
                                    <input v-model="whStorage.accessKeyId" class="h-[34px] w-full rounded-[9px] border bg-surface-2 px-2 font-mono text-[12.5px] text-ink outline-none focus:border-accent" style="border-color:var(--line)" />
                                </div>
                                <div>
                                    <label class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('catalog.warehouses.advanced.secretAccessKey') }}</label>
                                    <input v-model="whStorage.secretAccessKey" type="password" autocomplete="off" class="h-[34px] w-full rounded-[9px] border bg-surface-2 px-2 font-mono text-[12.5px] text-ink outline-none focus:border-accent" style="border-color:var(--line)" />
                                </div>
                            </div>

                            <div>
                                <label class="mb-1 block text-[11.5px] font-semibold text-ink-2">{{ t('catalog.warehouses.advanced.credMode') }}</label>
                                <Select v-model="whStorage.credMode" :options="whCredModeOptions" size="sm" />
                            </div>
                        </div>

                        <div class="mt-3 flex gap-2">
                            <button
                                type="button"
                                class="flex h-[34px] items-center gap-1.5 rounded-[9px] border-none px-[13px] text-[12.5px] font-semibold hover:brightness-105 disabled:opacity-60"
                                style="background:var(--accent); color:var(--accent-ink)"
                                :disabled="creating || !whCanCreate || !whStorageValid"
                                @click="createWarehouse"
                            >
                                <Spinner v-if="creating" :size="13" />
                                {{ t('catalog.warehouses.createButton') }}
                            </button>
                            <button
                                type="button"
                                class="h-[34px] rounded-[9px] border bg-transparent px-3 text-[12.5px] font-semibold text-ink-2 hover:border-ink-3"
                                style="border-color:var(--line)"
                                @click="toggleWhCreate"
                            >
                                {{ t('common.cancel') }}
                            </button>
                        </div>
                    </div>

                    <div
                        v-if="!warehouses.length"
                        class="border-t p-[12px_18px] text-[13px] text-ink-3"
                        style="border-color:var(--line-2)"
                    >
                        {{ t('catalog.warehouses.empty') }}
                    </div>
                    <div
                        v-for="w in warehouses"
                        :key="w.id"
                        data-testid="warehouse-row"
                        class="border-t p-[12px_18px]"
                        style="border-color:var(--line-2)"
                    >
                    <div class="flex items-center gap-[11px]">
                        <Icon name="database" :size="16" class="text-ink-3" />
                        <div v-if="whRenamingId === w.id" class="min-w-0 flex-1">
                            <div class="flex items-center gap-1.5">
                                <input
                                    v-model="whRenameValue"
                                    data-testid="warehouse-rename"
                                    :aria-label="t('catalog.warehouses.displayNameLabel')"
                                    :aria-invalid="!!whRenameError"
                                    :aria-describedby="whRenameError ? 'warehouse-rename-error' : undefined"
                                    class="h-[30px] min-w-0 flex-1 rounded-lg border px-2 text-[13px] text-ink outline-none focus:border-accent"
                                    :style="{ background: 'var(--surface)', borderColor: whRenameError ? 'var(--err)' : 'var(--line)' }"
                                    @keyup.enter="saveWhRename(w)"
                                    @keyup.escape="cancelWhRename"
                                />
                                <button
                                    type="button"
                                    class="h-[30px] rounded-lg border-none px-2.5 text-[12px] font-semibold disabled:opacity-60"
                                    style="background:var(--accent); color:var(--accent-ink)"
                                    :disabled="whRenaming || !whRenameValue.trim()"
                                    @click="saveWhRename(w)"
                                >{{ t('common.save') }}</button>
                                <button
                                    type="button"
                                    class="h-[30px] rounded-lg border bg-transparent px-2.5 text-[12px] font-semibold text-ink-2"
                                    style="border-color:var(--line)"
                                    @click="cancelWhRename"
                                >{{ t('common.cancel') }}</button>
                            </div>
                            <div v-if="whRenameError" id="warehouse-rename-error" role="alert" data-testid="warehouse-rename-error" class="mt-1 text-[11.5px] text-err">{{ whRenameError }}</div>
                        </div>
                        <div v-else class="min-w-0 flex-1">
                            <div class="truncate text-[13px] font-medium">{{ warehouseLabel(w) }}</div>
                            <div
                                v-if="warehouseLabel(w) !== warehouseSlug(w)"
                                class="truncate font-mono text-[11.5px] text-ink-3"
                                :title="t('catalog.warehouses.nameFixed')"
                            >{{ warehouseSlug(w) }}</div>
                        </div>
                        <button
                            v-if="canRenameWarehouses && whRenamingId !== w.id"
                            type="button"
                            class="h-[28px] rounded-lg border bg-transparent px-2.5 text-[12px] font-semibold text-ink-2 hover:border-accent hover:text-accent"
                            style="border-color:var(--line)"
                            @click="startWhRename(w)"
                        >{{ t('catalog.warehouses.rename') }}</button>
                        <span
                            v-if="warehouseSlug(w) === 'default'"
                            class="rounded-full px-2 py-[2px] text-[11px] font-bold"
                            style="background:var(--accent-soft); color:var(--accent-soft-ink)"
                        >default</span>
                        <button
                            v-if="trail.shown.value && w.slug && whRenamingId !== w.id"
                            type="button"
                            data-testid="warehouse-activity-toggle"
                            class="flex h-[28px] w-[28px] items-center justify-center rounded-lg border bg-transparent text-ink-2 hover:border-accent hover:text-accent"
                            :style="whActivityId === w.id ? 'border-color:var(--accent); color:var(--accent)' : 'border-color:var(--line)'"
                            :aria-expanded="whActivityId === w.id"
                            :title="whActivityId === w.id ? t('activityUi.hide') : t('activityUi.show')"
                            :aria-label="whActivityId === w.id ? t('activityUi.hide') : t('activityUi.show')"
                            @click="whActivityId = whActivityId === w.id ? '' : w.id"
                        ><Icon name="clock" :size="13" /></button>
                    </div>
                    <ActivityFeed v-if="whActivityId === w.id" kind="warehouse" :name="w.slug" :uid="w.id" :heading="false" class="mt-1.5 border-t border-dashed pt-1" style="border-color:var(--line)" />
                    </div>
                </div>

                <!-- connect guides -->
                <div class="overflow-hidden rounded-2xl border" style="background:var(--surface); border-color:var(--line); box-shadow:var(--shadow)">
                    <div class="p-[16px_18px_12px] text-[15px] font-bold">{{ t('catalog.connect.title') }}</div>
                    <template v-if="conn && connReady">
                        <div class="flex gap-1 p-[0_18px_12px]">
                            <button
                                type="button"
                                class="h-[30px] rounded-lg px-3 text-[12.5px] font-semibold"
                                :style="tabStyle('duckdb')"
                                @click="activeTab = 'duckdb'"
                            >DuckDB</button>
                            <button
                                type="button"
                                class="h-[30px] rounded-lg px-3 text-[12.5px] font-semibold"
                                :style="tabStyle('python')"
                                @click="activeTab = 'python'"
                            >Python</button>
                            <button
                                type="button"
                                class="h-[30px] rounded-lg px-3 text-[12.5px] font-semibold"
                                :style="tabStyle('go')"
                                @click="activeTab = 'go'"
                            >Go</button>
                        </div>
                        <div class="m-[0_18px_16px]">
                            <CodeSnippet :code="snippet.code" :filename="snippet.file" />
                            <!-- DuckDB 1.5 files such deletes where PyIceberg and iceberg-go do not look:
                                 duckdb/duckdb-iceberg#1274, fixed in DuckDB 2.0 for new deletes only. -->
                            <p v-if="activeTab !== 'duckdb'" class="mt-2 text-[12px] text-ink-3">
                                {{ t('catalog.connect.staleRowsNote', { library: activeTab === 'go' ? 'iceberg-go' : 'PyIceberg' }) }}
                            </p>
                        </div>
                    </template>
                    <div v-else class="p-[0_18px_16px] text-[13px] text-ink-3">{{ t('catalog.connect.notReady') }}</div>
                </div>
            </div>

            <div v-if="loadError" class="mt-4 text-[13px]" style="color:var(--err-ink)">{{ t('catalog.loadError') }}</div>
        </template>
    </div>
</template>
