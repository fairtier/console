<script setup lang="ts">
import { ref, computed, reactive, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { Code, ConnectError } from '@connectrpc/connect'
import { pipelineClient } from '../api'
import { displayNameRefused, errorMessage, fieldViolations } from '../api/errors'
import { displayNameRefusedLocally } from '../lib/displayName'
import Icon from '../components/ui/Icon.vue'
import Stepper from '../components/ui/Stepper.vue'
import Spinner from '../components/ui/Spinner.vue'
import DescribeStep from '../components/pipeline/DescribeStep.vue'
import DestinationCard from '../components/pipeline/DestinationCard.vue'
import FilesStep from '../components/pipeline/FilesStep.vue'
import CredentialsCard from '../components/pipeline/CredentialsCard.vue'
import SourceCard from '../components/pipeline/SourceCard.vue'
import TestConnectionCard from '../components/pipeline/TestConnectionCard.vue'
import VersionHistory from '../components/pipeline/VersionHistory.vue'
import DriftNotice from '../components/DriftNotice.vue'
import { definitionPath, hasDrift, type Dependants, type DriftLike } from '../lib/drift'
import { loadDependants } from '../composables/useDependants'
import { useToast } from '../composables/useToast'
import { useCronText } from '../composables/useCronText'
import { useGoogleConnect } from '../composables/useGoogleConnect'
import { useWorkspaceStore } from '../stores/workspace'
import { derivePipelineName, isValidPipelineName } from '../lib/pipelineName'
import {
    buildCredentials,
    buildSourceConfig,
    credentialsProvided,
    formFieldFor,
    googleScopeFor,
    guidedHoldsCredentials,
    isValidJson,
    missingSecrets,
    unpackSourceConfig,
} from '../lib/pipelineConfig'
import {
    emptyRestForm,
    SOURCE_GROUPS,
    sourceForKey,
    visibleSources,
    type DuckTable,
    type PipelineForm,
} from '../lib/pipelineSources'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const toast = useToast()

// Steps (0-based): Describe · Configure (· Files).
// Every step here is a real one. There used to be a stubbed Review step
// between the two and a stubbed Preview after them; nothing ever navigated
// forward into either, so the only way to reach Review was Back from
// Configure — which dropped the user onto a panel claiming AI drafting did
// not exist, one step after drafting had worked. Don't advertise a step in
// the stepper until it does something.
// The Files step exists only for file_upload pipelines: it opens right after
// creation, once there is a pipeline id to upload into.
const STEP_DESCRIBE = 0
const STEP_CONFIGURE = 1
const STEP_FILES = 2
const stepLabels = computed(() => [
  t('pipelinesUi.wizard.steps.describe'),
  t('pipelinesUi.wizard.steps.configure'),
  ...(source.value.fileDrop && !isEdit.value ? [t('pipelinesUi.wizard.steps.files')] : []),
])
const current = ref(STEP_DESCRIBE)

const editId = computed(() => (typeof route.query.id === 'string' ? route.query.id : ''))
const isEdit = computed(() => editId.value !== '')

// --- Configure step (the real, functional path) ---
const form = reactive<PipelineForm>({
  name: '',
  slug: '',
  // The picker's variant key, not the proto source_type — see PipelineForm.
  sourceKey: 'rest_api',
  // rest_api guided form, a view over a dlt RESTAPIConfig
  rest: emptyRestForm(),
  // values for the config's {"$secret": <name>} references (write-only)
  secretValues: {} as Record<string, string>,
  // google_sheets guided fields
  spreadsheet: '',
  rangeNames: [] as string[],
  // duckdb: a database behind an ATTACH template (mysql, mssql). Only the
  // password is a credential; the rest is the pipeline definition.
  dbHost: '',
  dbPort: '',
  dbDatabase: '',
  dbUser: '',
  dbPassword: '',
  // sql_database (PostgreSQL): the connection above plus an sslmode, in the
  // config; only the password is a credential. sqlStoredConnection is what
  // the stored password is bound to (null: a whole connection_string).
  dbSslMode: '',
  sqlStoredConnection: null,
  sqlConvert: false,
  sqlTables: [] as string[],
  sqlBackend: '',
  tables: [] as DuckTable[],
  // duckdb: a document or file read by a table function (pdf, webbed, httpfs,
  // gdrive). readerUrl holds a Drive *file id* for the Drive variant.
  readerUrl: '',
  readerFn: '',
  readerTable: '',
  // google_sheets: a workspace-level Google connection reference. The
  // preferred credential — credentials are sent as {oauth:{connection_id}} so
  // the pipeline follows the connection's lifecycle (rotate/disconnect once,
  // in Integrations).
  connectionId: '',
  // Edit only: drop the pipeline's stored credentials on save. Distinct from
  // "send nothing", which the server reads as keep-existing — without this a
  // pipeline can never let go of a connection, and the connection can then
  // never be disconnected (its in-use guard is unsatisfiable).
  detach: false,
  // google_sheets OAuth ("Sign in with Google"): a short-lived grant reference
  // returned by the consent popup. Legacy fallback for workspace planes that
  // do not serve ConnectionService yet: credentials are sent as
  // {oauth:{grant_id}}. Either way the raw service-account textarea is ignored.
  oauthGrantId: '',
  oauthEmail: '',
  // generic / advanced raw source_config
  sourceConfigRaw: '',
  // credentials (secret)
  credentialsRaw: '',
  // destination
  datasetName: '',
  writeDisposition: 'append',
  mergeStrategy: '',
  schedule: '',
})
const advancedJson = ref(false)
const formError = ref('')
// Per-field server validation errors, keyed by form field id. Populated from
// the ValidationErrors detail on a failed save (see submit()).
const fieldErrors = reactive<Record<string, string>>({})
const submitting = ref(false)
const loadingEdit = ref(false)

// Everything the wizard used to branch on per source type — guided form or
// raw JSON, credentials or none, schedule or manual, file drop, Google
// sign-in — is a capability the registry answers (src/lib/pipelineSources).
// An unknown source_type gets a generic entry rather than nothing.
const source = computed(() => sourceForKey(form.sourceKey))

// True while a guided form is what is on screen — which is what decides
// whether the form's own fields or the raw JSON editors are the source of
// truth, for the config and for the credentials alike.
const guidedMode = computed(() => source.value.guided && !advancedJson.value)

// The box describes itself, including which DuckDB extensions it accepts, so
// the picker offers a tile only where the save would succeed. Undefined on a
// box too old to say, which the registry reads as "offer everything".
const workspace = useWorkspaceStore()

// The source picker, driven by the registry rather than a hardcoded list.
//
// It lists *systems the customer has* — MySQL, a PDF, a file in Drive — in
// sections, not the transports underneath them. Several rows save the same
// proto source_type; the registry keeps the two apart.
const sourceOptions = computed(() => {
  const available = visibleSources(workspace.duckdbExtensions)
  const opts = SOURCE_GROUPS.flatMap((group) =>
    available
      .filter((s) => s.group === group)
      .map((s) => ({
        value: s.key,
        label: t(s.labelKey),
        group: t(`pipelinesUi.wizard.configure.sourceGroups.${group}`),
      })),
  )
  // A pipeline can hold a source_type this build has never heard of — a newer
  // workspace-api, a self-hoster's own source. ui/Select shows an unmatched
  // value as its placeholder rather than as the first option (which is how the
  // native <select> silently rewrote such a pipeline to rest_api on save), but
  // a picker that cannot name the type the user already has is still wrong.
  // So the current type is always selectable, named by itself.
  if (form.sourceKey && !opts.some((o) => o.value === form.sourceKey)) {
    opts.push({
      value: form.sourceKey,
      label: source.value.labelKey ? t(source.value.labelKey) : form.sourceKey,
      group: t('pipelinesUi.wizard.configure.sourceGroups.advanced'),
    })
  }
  return opts
})

// --- Google Sheets "Sign in with Google" (src/composables/useGoogleConnect) ---
// The probe, the consent popup, promoting the grant to a workspace connection
// and the connection picker all live in the composable, which writes into the
// form: a connection, a one-shot grant and a pasted service-account key are
// three ways to say the same thing, so setting one has to clear the other two.
// What this source needs from Google, which for duckdb depends on the
// extension its config names: gdrive reads Drive, mysql reads a database and
// must never put a Google consent in front of the user.
const googleScope = computed(() => googleScopeFor(form))
const google = useGoogleConnect(form, googleScope, isEdit)

// The pipeline's stored credential state, as the server reports it on edit.
// attachedConnectionId is '' when the pipeline holds its own credentials.
const attachedConnectionId = ref('')
const hasStoredCredentials = ref(false)

// Set once a file_upload pipeline exists, which is what opens the Files step.
const createdPipelineId = ref('')

// Selecting a source in the picker applies whatever that source declares as
// its defaults (file_upload: no credentials, no schedule, replace; a duckdb
// database: its dialect's port). Create only — an edit is already configured.
//
// A handler rather than a watcher on form.sourceKey, because the key also
// changes when a stored or drafted config is unpacked onto the form, and a
// watcher would fire *after* that and overwrite the very fields it just
// filled. Defaults belong to the act of choosing, not to the value.
function selectSource(key: string) {
  // A credential typed for one type is not the next one's: a MySQL password
  // would otherwise land in a PostgreSQL form keeping its connection string,
  // which shows no field for it, and be sent unseen.
  if (key !== form.sourceKey) {
    form.credentialsRaw = ''
    form.dbPassword = ''
  }
  form.sourceKey = key
  const next = sourceForKey(key)
  // Cloned, because a default can be an array (a database's empty table list)
  // and the form mutates what it is given: assigning the registry's own object
  // would make the next pipeline start with the previous one's tables.
  if (next.defaults && !isEdit.value) Object.assign(form, structuredClone(next.defaults))
}

// --- Schedule validity (src/lib/cron.ts) ---
// A malformed cron would be accepted by the API and then silently never fire
// on the box, so validate() has to see it. The spelled-out hint and the
// next-runs preview belong to the field and live with it in DestinationCard.
const cronText = useCronText()
const scheduleError = computed(() => cronText.error(form.schedule))

// The name in files follows the display name while creating (a typed name,
// an AI draft) until the user types one of their own; emptying the field
// hands it back. Fixed once the pipeline exists. Kept here, not in the card,
// because the draft fills the name while the card is not mounted.
const slugTouched = ref(false)
watch(
  () => form.name,
  (name) => {
    if (!isEdit.value && !slugTouched.value) form.slug = derivePipelineName(name)
  },
  { immediate: true },
)
// A refused name (spaces around it) is cleared as soon as it is edited.
watch(
  () => form.name,
  () => delete fieldErrors.name,
)
function onSlugInput(value: string) {
  // Emptied: proposed again from the next change of the name, so the
  // field does not refill under a backspace.
  form.slug = value.trim().toLowerCase()
  slugTouched.value = form.slug !== ''
}

function validate(): boolean {
  const errors: string[] = []
  if (!form.name.trim()) errors.push(t('pipelines.validation.nameRequired'))
  // The server's rule, on the name it will be sent: said on the input alone.
  else if (displayNameRefusedLocally(form.name.trim())) fieldErrors.name = t('common.displayNameSpaces')
  if (!isEdit.value && form.slug && !isValidPipelineName(form.slug)) {
    errors.push(t('pipelines.validation.slugInvalid'))
    fieldErrors.slug = t('pipelines.validation.slugInvalid')
  }
  if (!form.sourceKey) errors.push(t('pipelines.validation.sourceTypeRequired'))
  if (!form.datasetName.trim()) errors.push(t('pipelines.validation.datasetRequired'))
  if ((advancedJson.value || !source.value.guided) && !isValidJson(form.sourceConfigRaw)) {
    errors.push(`${t('pipelines.sourceConfig')}: ${t('pipelines.validation.invalidJson')}`)
  }
  // What the guided form itself knows it cannot save — a reader with no file,
  // a database with no tables. The server refuses these too; discovering that
  // through a round trip and a toast is the slow way to be told.
  if (guidedMode.value) {
    const keepCredentials = isEdit.value && hasStoredCredentials.value
    for (const key of source.value.formErrors?.(form, { keepCredentials }) ?? []) errors.push(t(key))
  }
  // A connected Google account uses the connection/grant, not the raw
  // textarea, so only validate the service-account JSON when neither is set.
  // A $secret-referencing source (rest_api) needs a value for every name it
  // refers to wherever nothing can be kept: a new pipeline, or one with no
  // stored credentials. Otherwise the server knows which names it holds.
  if (source.value.secretRefs && (!isEdit.value || !hasStoredCredentials.value)) {
    for (const name of missingSecrets(form, advancedJson.value)) {
      errors.push(t('pipelines.validation.secretRequired', { name }))
    }
  }
  // Its credentials are those values, never the raw textarea, so whatever
  // another type left there is not this pipeline's problem.
  // Nor does a guided form with its own credential fields read it.
  const editorRead = !(guidedMode.value && guidedHoldsCredentials(form))
  if (editorRead && !source.value.secretRefs && !form.connectionId && !form.oauthGrantId && !isValidJson(form.credentialsRaw)) {
    errors.push(`${t('pipelines.sourceCredentials')}: ${t('pipelines.validation.invalidJson')}`)
  }
  // On create, a Google-backed pipeline needs one credential method: a Google
  // connection, a one-shot grant, or a pasted credential.
  if (googleScope.value && !isEdit.value && !form.connectionId && !form.oauthGrantId && !form.credentialsRaw.trim()) {
    errors.push(t('pipelinesUi.wizard.configure.sheetsOAuth.required'))
  }
  // A malformed cron would be accepted by the API and then silently never fire
  // on the box — catch it here instead.
  if (scheduleError.value) errors.push(`${t('pipelines.schedule')}: ${scheduleError.value}`)
  formError.value = errors.join(' ')
  return errors.length === 0 && !fieldErrors.name
}

async function submit() {
  for (const k of Object.keys(fieldErrors)) delete fieldErrors[k]
  if (!validate()) return
  let sourceConfig: string
  let sourceCredentials: string
  try {
    sourceConfig = JSON.stringify(buildSourceConfig(form, advancedJson.value))
    sourceCredentials = JSON.stringify(buildCredentials(form, advancedJson.value))
  } catch {
    formError.value = t('pipelines.validation.invalidJson')
    return
  }
  submitting.value = true
  formError.value = ''
  try {
    if (isEdit.value) {
      await pipelineClient.updatePipeline({
        id: editId.value,
        expectedVersion: editVersion.value,
        // A rename changes the display name only. `name` is the same label
        // for an API that predates display_name; the slug is a precondition
        // (the pipeline's own), never a change.
        name: form.name.trim(),
        displayName: form.name.trim(),
        slug: form.slug,
        // The proto type, never the picker's key: 'duckdb/mysql' is a Console
        // word for `source_type: "duckdb"`.
        sourceType: source.value.id,
        sourceConfig,
        // Empty credentials = keep existing (server contract). A reconnected
        // Google account or a re-pasted key counts as new credentials.
        sourceCredentials: credentialsProvided(form, advancedJson.value) ? sourceCredentials : '',
        // ...and clearCredentials is the only way to say "drop them", which
        // keep-existing otherwise makes inexpressible. The two are mutually
        // exclusive; the picker cannot produce both at once.
        clearCredentials: form.detach,
        datasetName: form.datasetName.trim(),
        schedule: form.schedule.trim(),
        writeDisposition: form.writeDisposition,
        mergeStrategy: form.writeDisposition === 'merge' ? form.mergeStrategy : '',
        // The proto field is a plain bool, so the edit says it: as stored. The
        // form has no switch for it; a paused pipeline stays paused (and a
        // scheduled one does not start running) because someone edited it.
        enabled: editEnabled.value,
      })
      toast.success(t('pipelinesUi.toast.updated'))
    } else {
      const resp = await pipelineClient.createPipeline({
        name: form.name.trim(),
        displayName: form.name.trim(),
        // Only a name the user typed. A proposed one is the server's to
        // derive, which also makes it free (-2, -3 …) when it is taken.
        slug: slugTouched.value ? form.slug : '',
        sourceType: source.value.id,
        sourceConfig,
        sourceCredentials,
        datasetName: form.datasetName.trim(),
        schedule: form.schedule.trim(),
        writeDisposition: form.writeDisposition,
        mergeStrategy: form.writeDisposition === 'merge' ? form.mergeStrategy : '',
      })
      toast.success(t('pipelinesUi.toast.created'))
      // File-drop pipelines continue to the Files step: now that the pipeline
      // exists there is a prefix to upload into.
      if (source.value.fileDrop && resp.pipeline) {
        createdPipelineId.value = resp.pipeline.id
        current.value = STEP_FILES
        return
      }
    }
    router.push({ name: 'pipelines' })
  } catch (err) {
    if (slugTouched.value && err instanceof ConnectError && err.code === Code.AlreadyExists) {
      fieldErrors.slug = t('pipelines.validation.slugTaken')
    }
    for (const v of fieldViolations(err)) {
      // A refused display name: under the name input, in the UI's language.
      if (v.field === 'display_name') {
        fieldErrors.name = t('common.displayNameSpaces')
        continue
      }
      const key = formFieldFor(v.field)
      if (key && !fieldErrors[key]) fieldErrors[key] = v.description
    }
    // A refused name is said on its input alone.
    if (!displayNameRefused(err)) toast.error(errorMessage(err, t('pipelinesUi.toast.saveFailed')))
  } finally {
    submitting.value = false
  }
}

// Unpack a stored (or drafted) source_config into the form. One helper for
// both entry points: an edit and an AI draft must land on the same form, and
// the two used to do it with near-identical copies that had drifted apart.
function applySourceConfig(sourceType: string, sourceConfig: string) {
  const unpacked = unpackSourceConfig(sourceType, sourceConfig)
  // The config decides the tile: a duckdb pipeline naming the mysql extension
  // opens on MySQL, not on the advanced JSON entry.
  form.sourceKey = unpacked.key
  Object.assign(form, unpacked.fields)
  // What the stored credentials are bound to (sql_database's connection):
  // from the config as loaded, never from the JSON editor's way back.
  Object.assign(form, unpacked.stored)
  form.sourceConfigRaw = unpacked.raw
  advancedJson.value = unpacked.advanced
}

// --- Edit mode: prefill from getPipeline, jump straight to Configure ---
// How the pipeline and its file in git disagree (a refused git edit, a held
// deletion): said above the form, since saving here is one way out of both.
const editDrift = ref<(DriftLike & { path: string }) | null>(null)
const editDependants = ref<Dependants | null>(null)
// The version the form was filled from: a save over a change made since
// (another tab, MCP, a git push) is refused instead of overwriting it.
const editVersion = ref('')
// The pipeline's enabled flag as read with editVersion; the save sends it back.
const editEnabled = ref(true)

// The form's own upload or delete moves the pipeline's version and its
// files list. Before each, the version is read: still the one the form was
// filled from means nobody else changed it, so after the write the form
// takes the new version and files list (else its save would be refused by
// its own upload, and the old files list written back). Moved already means
// someone else changed it: the form keeps its version, and its save is
// refused, as it should be. Nothing typed is reread. Only the upload itself
// is a window: a change landing during it is taken in with it.
let filesWriteOwn = false
async function beforeFilesWrite() {
  filesWriteOwn = false
  try {
    const p = (await pipelineClient.getPipeline({ id: editId.value })).pipeline
    filesWriteOwn = !!p && p.version === editVersion.value
  } catch {
    // Unknown: keep the version, a save may then be refused.
  }
}
async function afterFilesWrite() {
  if (!filesWriteOwn) return
  filesWriteOwn = false
  try {
    const p = (await pipelineClient.getPipeline({ id: editId.value })).pipeline
    if (!p) return
    editVersion.value = p.version
    editEnabled.value = p.enabled
    if (p.sourceType === source.value.id) applySourceConfig(p.sourceType, p.sourceConfig)
  } catch {
    // The save stays against the version read; a conflict says so then.
  }
}

async function loadForEdit() {
  loadingEdit.value = true
  try {
    const resp = await pipelineClient.getPipeline({ id: editId.value })
    const p = resp.pipeline
    if (!p) return
    editDrift.value = hasDrift(p)
      ? { refusedBlobSha: p.refusedBlobSha, deletionPending: p.deletionPending, deletionRefused: p.deletionRefused, path: definitionPath('pipeline', p.slug) || p.displayName || p.name }
      : null
    editDependants.value = null
    if (p.deletionPending && p.deletionRefused) void loadDependants({ kind: 'pipeline', id: p.id }).then((d) => (editDependants.value = d))
    editVersion.value = p.version
    editEnabled.value = p.enabled
    form.name = p.displayName || p.name
    form.slug = p.slug
    form.datasetName = p.datasetName
    form.schedule = p.schedule
    form.writeDisposition = p.writeDisposition || 'append'
    form.mergeStrategy = p.mergeStrategy
    applySourceConfig(p.sourceType, p.sourceConfig)
    // Credential material is write-only and stays empty (empty = keep existing
    // on save). The connection *reference* is not material, and showing it is
    // the difference between an editor that says which account is attached and
    // one that looks blank while the server keeps a credential the user
    // believes they removed.
    attachedConnectionId.value = resp.connectionId
    hasStoredCredentials.value = resp.hasCredentials
    form.secretValues = {}
    form.connectionId = resp.connectionId
    form.detach = false
  } finally {
    loadingEdit.value = false
  }
}

onMounted(() => {
  // The picker needs the box's capabilities. Deduplicated in the store, so
  // asking here costs nothing when the layout already has them — and means a
  // deep link straight to the wizard does not race them.
  void workspace.ensureLoaded()
  if (isEdit.value) {
    current.value = STEP_CONFIGURE
    loadForEdit()
  }
})

function goConfigure() {
  current.value = STEP_CONFIGURE
}

// Pre-fill the Configure form from a drafted CreatePipelineRequest. Shares
// applySourceConfig with loadForEdit, so a draft and an edit land on the same
// form by construction.
function applyDraft(d: {
  name: string
  sourceType: string
  sourceConfig: string
  datasetName: string
  schedule: string
  writeDisposition: string
  mergeStrategy: string
}) {
  form.name = d.name
  form.datasetName = d.datasetName
  form.schedule = d.schedule
  form.writeDisposition = d.writeDisposition || 'append'
  form.mergeStrategy = d.mergeStrategy
  // Credentials are never drafted — the user fills them in Configure.
  form.credentialsRaw = ''
  form.dbPassword = ''
  form.secretValues = {}
  google.disconnect()
  // Resolves the variant too: a drafted {source_type: duckdb, extension:
  // mysql} lands on the MySQL form, which is the path most users arrive by.
  applySourceConfig(d.sourceType || 'rest_api', d.sourceConfig)
}

function goBack() {
  current.value = Math.max(STEP_DESCRIBE, current.value - 1)
}

</script>

<template>
  <div style="max-width:780px; margin:0 auto; padding:26px 34px 90px;">
    <button
      @click="router.push({ name: 'pipelines' })"
      style="display:flex; align-items:center; gap:6px; border:none; background:transparent; color:var(--ink-3); font-family:inherit; font-size:13px; font-weight:600; cursor:pointer; padding:0; margin-bottom:18px;"
    >
      <Icon name="chevronLeft" :size="15" />{{ t('pipelinesUi.wizard.back') }}
    </button>

    <div v-if="isEdit" style="margin-bottom:18px;">
      <h1 style="margin:0; font-size:20px; font-weight:700; letter-spacing:-.01em;">{{ t('pipelinesUi.wizard.editTitle') }}</h1>
      <DriftNotice
        v-if="editDrift"
        :item="editDrift"
        kind="pipeline"
        :path="editDrift.path"
        variant="notice"
        :dependants="editDependants"
        style="margin-top:12px;"
      />
    </div>

    <!-- Stepper. Editing is a single form, not a walk through the wizard —
         a stepper there would only ever show Configure. -->
    <div v-if="!isEdit" style="margin-bottom:24px;">
      <Stepper :steps="stepLabels" :current="current" />
    </div>

    <!-- Loading (edit prefill) -->
    <div v-if="loadingEdit" style="display:flex; align-items:center; justify-content:center; padding:60px 0;">
      <Spinner />
    </div>

    <template v-else>
      <!-- STEP 1: DESCRIBE (AI drafting) -->
      <DescribeStep
        v-if="current === STEP_DESCRIBE"
        @drafted="applyDraft"
        @configure="goConfigure"
      />

      <!-- STEP 2: CONFIGURE -->
      <div v-else-if="current === STEP_CONFIGURE">
        <SourceCard
          v-model:advanced-json="advancedJson"
          :form="form"
          :source="source"
          :options="sourceOptions"
          :field-errors="fieldErrors"
          :is-edit="isEdit"
          :pipeline-id="editId"
          :has-stored-credentials="hasStoredCredentials"
          @select-source="selectSource"
          @slug-input="onSlugInput"
          :before-files-write="beforeFilesWrite"
          :after-files-write="afterFilesWrite"
        />

        <!-- Credentials. file_upload needs none: the platform uses the
             workspace's own storage credentials. -->
        <CredentialsCard
          v-if="source.credentials"
          :form="form"
          :source="source"
          :google="google"
          :is-edit="isEdit"
          :advanced-json="advancedJson"
          :attached-connection-id="attachedConnectionId"
          :has-stored-credentials="hasStoredCredentials"
          :field-errors="fieldErrors"
        />

        <!-- "Test connection". The card hides itself unless the box says it
             can probe this source type; the probe runs there, not here. -->
        <TestConnectionCard
          :form="form"
          :source="source"
          :advanced-json="advancedJson"
          :is-edit="isEdit"
          :pipeline-id="editId"
        />

        <DestinationCard :form="form" :schedulable="source.schedulable" :field-errors="fieldErrors" />

        <p v-if="formError" style="color:var(--err); font-size:13px; margin:0 0 14px;">{{ formError }}</p>

        <div style="display:flex; justify-content:space-between; align-items:center;">
          <button
            @click="isEdit ? router.push({ name: 'pipelines' }) : goBack()"
            style="display:flex; align-items:center; gap:7px; height:42px; padding:0 16px; border:1px solid var(--line); border-radius:11px; background:var(--surface); color:var(--ink-2); font-family:inherit; font-size:14px; font-weight:600; cursor:pointer;"
          >
            <Icon name="chevronLeft" :size="15" />{{ t('common.back') }}
          </button>
          <button
            @click="submit"
            :disabled="submitting"
            style="display:flex; align-items:center; gap:8px; height:42px; padding:0 20px; border:none; border-radius:11px; background:var(--accent); color:var(--accent-ink); font-family:inherit; font-size:14px; font-weight:600; cursor:pointer; box-shadow:var(--shadow);"
            :style="submitting ? 'opacity:.6; cursor:not-allowed;' : ''"
          >
            <Spinner v-if="submitting" :size="16" />
            <Icon v-else name="check" :size="16" />
            {{ isEdit ? t('pipelinesUi.wizard.configure.submitSave') : t('pipelinesUi.wizard.configure.submitCreate') }}
          </button>
        </div>
      </div>

      <!-- STEP 3: FILES (file_upload only, after the pipeline exists) -->
      <FilesStep
        v-else-if="current === STEP_FILES"
        :pipeline-id="createdPipelineId"
        @done="router.push({ name: 'pipelines' })"
      />

      <!-- Version history: the component hides itself when the workspace has
           no git mirror to read (see VersionHistory.vue). -->
      <VersionHistory
        v-if="isEdit && current === STEP_CONFIGURE"
        :pipeline-id="editId"
        :pipeline-version="editVersion"
        @restored="loadForEdit"
      />
    </template>
  </div>
</template>
