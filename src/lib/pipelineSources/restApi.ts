// The rest_api source: its source_config IS a dlt RESTAPIConfig
// (dlt/sources/rest_api/typing.py) — `client`, `resources`, optionally
// `resource_defaults` — with every secret held as a `{"$secret": "<name>"}`
// reference whose value travels in the credentials (see ../secretRefs.ts).
//
// The guided form is a *view* over that config, not a format of its own: it
// covers the common case (a base URL, one of four auth choices, one of the
// paginators, resources with a path, a data selector and a primary key) and
// writes exactly the dlt keys for it. A config carrying anything it has no
// control for — headers, params, incremental, a per-resource
// write_disposition, resource_defaults, a key from a newer dlt — is not
// guidable and opens in the JSON editor, so nothing is silently dropped.
//
// What the form will not do is pick a paginator for the user. No paginator in
// dlt means "detect one", and when detection fails dlt falls back to a single
// page with a log line nobody reads: a run that loads page one and reports
// success. So the guided form starts with none chosen and refuses to save
// until one is, `auto` included only as an explicit choice.

import { secretRef, secretRefName } from '../secretRefs'
import type { PipelineForm, PipelineSource, RestAuthType, RestForm, RestPaginatorType, RestResource } from './types'

/** The pre-change flat shape's top-level keys. Never migrated — see configNotice. */
export const OLD_SHAPE_KEYS = [
    'base_url',
    'auth_method',
    'pagination',
    'params',
    'paginator',
    'primary_key',
    'write_disposition',
    'incremental',
] as const

/** isOldShape: a config in the format this source used before it was a dlt RESTAPIConfig. */
export function isOldShape(parsed: Record<string, unknown>): boolean {
    return OLD_SHAPE_KEYS.some((k) => k in parsed)
}

type AuthWithSecret = Exclude<RestAuthType, 'none'>

/**
 * The secret name a newly chosen auth type refers to. A loaded config keeps
 * its own names; these are only what the form writes when it picks one itself.
 */
export const DEFAULT_AUTH_SECRET: Record<AuthWithSecret, string> = {
    bearer: 'token',
    api_key: 'api_key',
    http_basic: 'password',
}

/** The dlt key each guided auth type keeps its secret under. */
const AUTH_SECRET_FIELD: Record<AuthWithSecret, string> = {
    bearer: 'token',
    api_key: 'api_key',
    http_basic: 'password',
}

/** The keys each guided auth type may carry, `type` included. */
const AUTH_KEYS: Record<AuthWithSecret, string[]> = {
    bearer: ['type', 'token'],
    api_key: ['type', 'name', 'location', 'api_key'],
    http_basic: ['type', 'username', 'password'],
}

/**
 * How a paginator field is typed in and written.
 * - string: written when non-empty, otherwise left to dlt's default.
 * - int:    an integer; written when non-empty.
 * - total:  `total_path`, whose dlt default ("total") fails every run against
 *           an API that has no such field. Empty is written as null — no
 *           total, stop at the first empty page — and a config without the
 *           key reads back as "total", dlt's default made visible.
 */
export type PaginatorFieldKind = 'string' | 'int' | 'total'

export interface PaginatorField {
    /** The dlt key, e.g. 'cursor_path'. Also its label's i18n key under rest.paginatorFields. */
    key: string
    kind: PaginatorFieldKind
    required?: boolean
    /** dlt's own default, shown as the placeholder. */
    placeholder?: string
}

/**
 * The guided paginators and their main fields (dlt 1.33,
 * dlt/sources/helpers/rest_client/paginators.py). A paginator config with any
 * other key — has_more_path, stop_after_empty_page, a *_body_path — is JSON.
 * `header_cursor` is JSON-only; `json_response` is deprecated and refused.
 */
export const PAGINATOR_FIELDS: Record<Exclude<RestPaginatorType, ''>, PaginatorField[]> = {
    single_page: [],
    page_number: [
        { key: 'page_param', kind: 'string', placeholder: 'page' },
        { key: 'base_page', kind: 'int', placeholder: '0' },
        { key: 'total_path', kind: 'total' },
        { key: 'maximum_page', kind: 'int' },
    ],
    offset: [
        { key: 'limit', kind: 'int', required: true, placeholder: '100' },
        { key: 'offset_param', kind: 'string', placeholder: 'offset' },
        { key: 'limit_param', kind: 'string', placeholder: 'limit' },
        { key: 'total_path', kind: 'total' },
    ],
    cursor: [
        { key: 'cursor_path', kind: 'string', placeholder: 'cursors.next' },
        { key: 'cursor_param', kind: 'string', placeholder: 'cursor' },
    ],
    json_link: [{ key: 'next_url_path', kind: 'string', placeholder: 'next' }],
    header_link: [{ key: 'links_next_key', kind: 'string', placeholder: 'next' }],
    auto: [],
}

/** The paginator types in the order the picker offers them. */
export const PAGINATOR_TYPES = Object.keys(PAGINATOR_FIELDS) as Exclude<RestPaginatorType, ''>[]

const INT = /^-?\d+$/

/** A blank guided form: nothing chosen, nothing assumed. */
export function emptyRestForm(): RestForm {
    return {
        baseUrl: '',
        authType: 'none',
        authSecret: '',
        apiKeyName: '',
        apiKeyLocation: 'header',
        basicUsername: '',
        paginatorType: '',
        paginatorParams: {},
        resources: [],
    }
}

/** A new resource row, its path defaulting to its name the way dlt's does. */
export function newRestResource(name: string): RestResource {
    const n = name.trim()
    return { name: n, path: n.replace(/^\/+/, ''), dataSelector: '', primaryKey: '' }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === 'object' && !Array.isArray(v)
}

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

/** A string the form can show and write back unchanged: non-empty, untrimmed. */
function plain(v: unknown): v is string {
    return typeof v === 'string' && v !== '' && v.trim() === v
}

function onlyKeys(o: Record<string, unknown>, allowed: string[]): boolean {
    return Object.keys(o).every((k) => allowed.includes(k))
}

/** A primary_key the form can show: a string, or a list of comma-free strings. */
function guidablePrimaryKey(v: unknown): boolean {
    if (typeof v === 'string') return plain(v) && !v.includes(',')
    return Array.isArray(v) && v.length > 0 && v.every((x) => plain(x) && !x.includes(','))
}

function guidableResource(r: unknown): boolean {
    if (typeof r === 'string') return plain(r) && !r.startsWith('/')
    if (!isPlainObject(r)) return false
    if (!onlyKeys(r, ['name', 'primary_key', 'endpoint'])) return false
    if (!plain(r.name)) return false
    if (r.primary_key !== undefined && !guidablePrimaryKey(r.primary_key)) return false
    // Empty or padded values stay in JSON: the form trims and drops them,
    // and to dlt "" is not the same as absent (an empty path is the base URL).
    const ep = r.endpoint
    if (ep === undefined) return true
    if (typeof ep === 'string') return plain(ep)
    if (!isPlainObject(ep) || !onlyKeys(ep, ['path', 'data_selector'])) return false
    if (ep.path !== undefined && !plain(ep.path)) return false
    if (ep.data_selector !== undefined && !plain(ep.data_selector)) return false
    return true
}

function guidableAuth(a: unknown): boolean {
    if (a === undefined) return true
    if (!isPlainObject(a)) return false
    const type = a.type
    if (type !== 'bearer' && type !== 'api_key' && type !== 'http_basic') return false
    if (!onlyKeys(a, AUTH_KEYS[type])) return false
    // The secret field must be a reference. A plain string there is a
    // credential in the config, which the server refuses; the JSON editor is
    // where the user sees it and fixes it.
    if (secretRefName(a[AUTH_SECRET_FIELD[type]]) === null) return false
    if (type === 'api_key') {
        if (a.name !== undefined && !plain(a.name)) return false
        if (a.location !== undefined && a.location !== 'header' && a.location !== 'query') return false
    }
    if (type === 'http_basic' && !plain(a.username)) return false
    return true
}

function guidablePaginator(p: unknown): boolean {
    if (p === undefined) return true
    if (typeof p === 'string') return hasOwn(PAGINATOR_FIELDS, p)
    if (!isPlainObject(p) || typeof p.type !== 'string' || !hasOwn(PAGINATOR_FIELDS, p.type)) return false
    const fields = PAGINATOR_FIELDS[p.type as keyof typeof PAGINATOR_FIELDS]
    for (const [k, v] of Object.entries(p)) {
        if (k === 'type') continue
        const f = fields.find((x) => x.key === k)
        if (!f) return false
        if (f.kind === 'string' && !plain(v)) return false
        if (f.kind === 'int' && !Number.isInteger(v)) return false
        if (f.kind === 'total' && v !== null && !plain(v)) return false
    }
    return true
}

function readResource(r: unknown): RestResource {
    if (typeof r === 'string') return newRestResource(r)
    const o = r as Record<string, unknown>
    const name = o.name as string
    const ep = o.endpoint
    // No endpoint, or no path in it, means dlt requests the resource's name.
    let path = name
    let dataSelector = ''
    if (typeof ep === 'string') path = ep
    else if (isPlainObject(ep)) {
        if (typeof ep.path === 'string') path = ep.path
        if (typeof ep.data_selector === 'string') dataSelector = ep.data_selector
    }
    const pk = o.primary_key
    const primaryKey = typeof pk === 'string' ? pk : Array.isArray(pk) ? pk.join(', ') : ''
    return { name, path, dataSelector, primaryKey }
}

function readPaginator(p: unknown): Pick<RestForm, 'paginatorType' | 'paginatorParams'> {
    if (p === undefined) return { paginatorType: '', paginatorParams: {} }
    const obj: Record<string, unknown> = typeof p === 'string' ? { type: p } : (p as Record<string, unknown>)
    const type = obj.type as Exclude<RestPaginatorType, ''>
    const params: Record<string, string> = {}
    for (const f of PAGINATOR_FIELDS[type]) {
        const v = obj[f.key]
        if (f.kind === 'total') params[f.key] = v === undefined ? 'total' : v === null ? '' : String(v)
        else if (v !== undefined) params[f.key] = String(v)
    }
    return { paginatorType: type, paginatorParams: params }
}

function readAuth(
    a: unknown,
): Pick<RestForm, 'authType' | 'authSecret' | 'apiKeyName' | 'apiKeyLocation' | 'basicUsername'> {
    if (!isPlainObject(a)) {
        return { authType: 'none', authSecret: '', apiKeyName: '', apiKeyLocation: 'header', basicUsername: '' }
    }
    const type = a.type as AuthWithSecret
    return {
        authType: type,
        authSecret: secretRefName(a[AUTH_SECRET_FIELD[type]]) ?? DEFAULT_AUTH_SECRET[type],
        apiKeyName: type === 'api_key' && typeof a.name === 'string' ? a.name : '',
        apiKeyLocation: type === 'api_key' && a.location === 'query' ? 'query' : 'header',
        basicUsername: type === 'http_basic' && typeof a.username === 'string' ? a.username : '',
    }
}

function writeAuth(f: RestForm): Record<string, unknown> | null {
    if (f.authType === 'none') return null
    const ref = secretRef(f.authSecret.trim() || DEFAULT_AUTH_SECRET[f.authType])
    switch (f.authType) {
        case 'bearer':
            return { type: 'bearer', token: ref }
        case 'api_key': {
            const out: Record<string, unknown> = { type: 'api_key' }
            if (f.apiKeyName.trim()) out.name = f.apiKeyName.trim()
            out.location = f.apiKeyLocation
            out.api_key = ref
            return out
        }
        case 'http_basic':
            return { type: 'http_basic', username: f.basicUsername.trim(), password: ref }
    }
}

function writePaginator(f: RestForm): Record<string, unknown> | null {
    if (!f.paginatorType) return null
    const out: Record<string, unknown> = { type: f.paginatorType }
    for (const field of PAGINATOR_FIELDS[f.paginatorType]) {
        const raw = (f.paginatorParams[field.key] ?? '').trim()
        if (field.kind === 'total') {
            out[field.key] = raw === '' ? null : raw
        } else if (raw !== '') {
            // A non-integer in an int field is a form error (formErrors); it
            // is written as typed so the JSON view shows what was meant.
            out[field.key] = field.kind === 'int' && INT.test(raw) ? Number(raw) : raw
        }
    }
    return out
}

function writePrimaryKey(pk: string): string | string[] | null {
    const parts = pk
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    if (parts.length === 0) return null
    return parts.length === 1 ? parts[0]! : parts
}

function writeResource(r: RestResource): Record<string, unknown> {
    const out: Record<string, unknown> = { name: r.name.trim() }
    const pk = writePrimaryKey(r.primaryKey)
    if (pk !== null) out.primary_key = pk
    const endpoint: Record<string, unknown> = { path: r.path.trim() }
    if (r.dataSelector.trim()) endpoint.data_selector = r.dataSelector.trim()
    out.endpoint = endpoint
    return out
}

export const restApi: PipelineSource = {
    key: 'rest_api',
    id: 'rest_api',
    group: 'apis',
    labelKey: 'pipelines.sourceTypes.rest_api',
    badge: { abbr: 'API', bg: 'var(--accent-soft)', fg: 'var(--accent-soft-ink)' },

    guided: true,
    credentials: true,
    secretRefs: true,
    credentialFields: [],
    schedulable: true,
    fileDrop: false,
    googleScope: () => '',

    configPlaceholder:
        '{\n' +
        '  "client": {\n' +
        '    "base_url": "https://api.example.com/v1/",\n' +
        '    "auth": {"type": "bearer", "token": {"$secret": "token"}},\n' +
        '    "paginator": {"type": "single_page"}\n' +
        '  },\n' +
        '  "resources": [{"name": "orders", "endpoint": {"path": "orders"}}]\n' +
        '}',
    // Never shown — the Credentials card asks for one value per $secret name —
    // but it is the shape those values are sent in.
    credentialsPlaceholder: '{"secrets": {"token": "…"}}',

    isGuidable(parsed) {
        if (!onlyKeys(parsed, ['client', 'resources'])) return false
        const client = parsed.client
        if (client !== undefined) {
            if (!isPlainObject(client) || !onlyKeys(client, ['base_url', 'auth', 'paginator'])) return false
            if (client.base_url !== undefined && typeof client.base_url !== 'string') return false
            if (!guidableAuth(client.auth) || !guidablePaginator(client.paginator)) return false
        }
        const resources = parsed.resources
        if (resources !== undefined) {
            if (!Array.isArray(resources) || !resources.every(guidableResource)) return false
        }
        return true
    },

    configNotice(parsed) {
        return isOldShape(parsed) ? 'pipelinesUi.wizard.configure.rest.oldFormat' : null
    },

    toForm(parsed): Partial<PipelineForm> {
        // The whole rest form is written, defaults included: the form may be
        // carrying another pipeline's leftovers.
        const client = isPlainObject(parsed.client) ? parsed.client : {}
        return {
            rest: {
                baseUrl: typeof client.base_url === 'string' ? client.base_url : '',
                ...readAuth(client.auth),
                ...readPaginator(client.paginator),
                resources: Array.isArray(parsed.resources) ? parsed.resources.map(readResource) : [],
            },
        }
    },

    toConfig(form) {
        const f = form.rest
        const client: Record<string, unknown> = {}
        if (f.baseUrl.trim()) client.base_url = f.baseUrl.trim()
        const auth = writeAuth(f)
        if (auth) client.auth = auth
        const paginator = writePaginator(f)
        if (paginator) client.paginator = paginator
        return { client, resources: f.resources.map(writeResource) }
    },

    formErrors(form) {
        const f = form.rest
        const errors: string[] = []
        if (!f.baseUrl.trim()) errors.push('pipelines.validation.baseUrlRequired')
        if (f.authType === 'http_basic' && !f.basicUsername.trim()) errors.push('pipelines.validation.usernameRequired')
        if (!f.paginatorType) {
            errors.push('pipelines.validation.paginatorRequired')
        } else {
            for (const field of PAGINATOR_FIELDS[f.paginatorType]) {
                const raw = (f.paginatorParams[field.key] ?? '').trim()
                if (field.required && raw === '') errors.push('pipelines.validation.paginatorFieldRequired')
                else if (field.kind === 'int' && raw !== '' && !INT.test(raw)) {
                    errors.push('pipelines.validation.paginatorFieldInteger')
                }
            }
        }
        if (f.resources.length === 0) errors.push('pipelines.validation.resourcesRequired')
        else if (f.resources.some((r) => !r.name.trim() || !r.path.trim())) {
            errors.push('pipelines.validation.resourceNamePathRequired')
        }
        return [...new Set(errors)]
    },

    defaults: { rest: emptyRestForm() },
}
