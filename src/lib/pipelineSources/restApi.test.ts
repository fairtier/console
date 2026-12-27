import { describe, expect, test } from 'bun:test'
import {
    buildCredentials,
    buildSourceConfig,
    credentialsProvided,
    guidedConfigText,
    guidedFieldsFromText,
    missingSecrets,
    secretNamesFor,
    unpackSourceConfig,
} from '../pipelineConfig'
import { emptyRestForm, PAGINATOR_FIELDS, PAGINATOR_TYPES, sourceFor } from './index'
import { isOldShape } from './restApi'
import type { PipelineForm, RestForm } from './types'

const restApi = sourceFor('rest_api')

function blankForm(over: Partial<PipelineForm> = {}): PipelineForm {
    return {
        name: '',
        slug: '',
        sourceKey: 'rest_api',
        rest: emptyRestForm(),
        secretValues: {},
        spreadsheet: '',
        rangeNames: [],
        dbHost: '',
        dbPort: '',
        dbDatabase: '',
        dbUser: '',
        dbPassword: '',
        dbSslMode: '',
        sqlStoredConnection: null,
        sqlConvert: false,
        sqlTables: [],
        sqlBackend: '',
        tables: [],
        readerUrl: '',
        readerFn: '',
        readerTable: '',
        connectionId: '',
        detach: false,
        oauthGrantId: '',
        oauthEmail: '',
        sourceConfigRaw: '',
        credentialsRaw: '',
        datasetName: '',
        writeDisposition: 'append',
        mergeStrategy: '',
        schedule: '',
        ...over,
    }
}

function restForm(over: Partial<RestForm>): PipelineForm {
    return blankForm({ rest: { ...emptyRestForm(), ...over } })
}

/** Open a config in the guided form and save it again. */
function roundTrip(cfg: Record<string, unknown>): Record<string, unknown> {
    expect(restApi.isGuidable(cfg)).toBe(true)
    return restApi.toConfig(blankForm(restApi.toForm(cfg)))
}

const base = { base_url: 'https://api.example.com/v1/' }
const oneResource = [{ name: 'orders', endpoint: { path: 'orders' } }]
const page1 = { type: 'single_page' }

/** The contract's own example, guided half: what the form writes. */
const CONTRACT_EXAMPLE = {
    client: {
        base_url: 'https://api.example.com/v1/',
        auth: { type: 'api_key', name: 'X-API-Key', location: 'header', api_key: { $secret: 'api_key' } },
        paginator: { type: 'cursor', cursor_path: 'data[-1].id', cursor_param: 'starting_after' },
    },
    resources: [{ name: 'orders', primary_key: 'id', endpoint: { path: 'orders', data_selector: 'data' } }],
}

describe('rest_api: the guided form round-trips a dlt RESTAPIConfig', () => {
    test("the contract's example survives unchanged", () => {
        expect(roundTrip(CONTRACT_EXAMPLE)).toEqual(CONTRACT_EXAMPLE)
    })

    test.each([
        ['bearer', { type: 'bearer', token: { $secret: 'token' } }],
        ['api_key in a header', { type: 'api_key', name: 'X-API-Key', location: 'header', api_key: { $secret: 'api_key' } }],
        ['api_key in the query', { type: 'api_key', name: 'apikey', location: 'query', api_key: { $secret: 'k' } }],
        ['http_basic', { type: 'http_basic', username: 'user', password: { $secret: 'password' } }],
    ])('auth: %s', (_, auth) => {
        const cfg = { client: { ...base, auth, paginator: page1 }, resources: oneResource }
        expect(roundTrip(cfg)).toEqual(cfg)
    })

    test('no auth writes no auth key', () => {
        const cfg = { client: { ...base, paginator: page1 }, resources: oneResource }
        expect(roundTrip(cfg)).toEqual(cfg)
    })

    test('a loaded auth keeps its own secret name', () => {
        const cfg = {
            client: { ...base, auth: { type: 'bearer', token: { $secret: 'shop_token' } }, paginator: page1 },
            resources: oneResource,
        }
        expect(restApi.toForm(cfg).rest?.authSecret).toBe('shop_token')
        expect(roundTrip(cfg)).toEqual(cfg)
    })

    test('api_key without a location reads as header and is written explicitly', () => {
        const auth = { type: 'api_key', api_key: { $secret: 'k' } }
        const out = roundTrip({ client: { ...base, auth, paginator: page1 }, resources: oneResource })
        expect((out.client as Record<string, unknown>).auth).toEqual({ ...auth, location: 'header' })
    })

    test.each([
        ['single_page', { type: 'single_page' }],
        ['page_number', { type: 'page_number', page_param: 'p', base_page: 1, total_path: 'meta.pages', maximum_page: 50 }],
        ['page_number without a total', { type: 'page_number', total_path: null }],
        ['offset', { type: 'offset', limit: 100, offset_param: 'skip', limit_param: 'take', total_path: null }],
        ['cursor', { type: 'cursor', cursor_path: 'next_cursor', cursor_param: 'after' }],
        ['json_link', { type: 'json_link', next_url_path: 'links.next' }],
        ['header_link', { type: 'header_link', links_next_key: 'next' }],
        ['auto (explicitly chosen)', { type: 'auto' }],
    ])('paginator: %s', (_, paginator) => {
        const cfg = { client: { ...base, paginator }, resources: oneResource }
        expect(roundTrip(cfg)).toEqual(cfg)
    })

    test("total_path left out reads as dlt's default and is written explicitly", () => {
        // Absent means "total" to dlt; the form shows it and writes it, which
        // is the same config. Empty means null — no total.
        const out = roundTrip({ client: { ...base, paginator: { type: 'page_number' } }, resources: oneResource })
        expect((out.client as Record<string, unknown>).paginator).toEqual({ type: 'page_number', total_path: 'total' })
    })

    test("a paginator's string shorthand reads as its type", () => {
        const out = roundTrip({ client: { ...base, paginator: 'header_link' }, resources: oneResource })
        expect((out.client as Record<string, unknown>).paginator).toEqual({ type: 'header_link' })
    })

    test('every guided paginator type round-trips with all its fields filled', () => {
        for (const type of PAGINATOR_TYPES) {
            const paginator: Record<string, unknown> = { type }
            for (const f of PAGINATOR_FIELDS[type]) paginator[f.key] = f.kind === 'int' ? 7 : `x_${f.key}`
            const cfg = { client: { ...base, paginator }, resources: oneResource }
            expect(roundTrip(cfg)).toEqual(cfg)
        }
    })

    test('resources: both endpoint forms are read, the object form is written', () => {
        const cfg = {
            client: { ...base, paginator: page1 },
            resources: [
                'users',
                { name: 'orders', endpoint: 'v2/orders' },
                { name: 'items' },
                { name: 'events', primary_key: ['id', 'ts'], endpoint: { path: 'events', data_selector: 'data.items' } },
            ],
        }
        expect(roundTrip(cfg).resources).toEqual([
            { name: 'users', endpoint: { path: 'users' } },
            { name: 'orders', endpoint: { path: 'v2/orders' } },
            { name: 'items', endpoint: { path: 'items' } },
            { name: 'events', primary_key: ['id', 'ts'], endpoint: { path: 'events', data_selector: 'data.items' } },
        ])
    })

    test('a compound key is typed with commas', () => {
        const form = restForm({ resources: [{ name: 'a', path: 'a', dataSelector: '', primaryKey: 'id, ts' }] })
        expect(restApi.toConfig(form).resources).toEqual([{ name: 'a', primary_key: ['id', 'ts'], endpoint: { path: 'a' } }])
    })

    test('an empty form writes the two required keys and nothing it was not told', () => {
        expect(restApi.toConfig(blankForm())).toEqual({ client: {}, resources: [] })
        expect(restApi.toForm({})).toEqual({ rest: emptyRestForm() })
    })
})

describe('rest_api: the form never picks a paginator', () => {
    test('a new form has none chosen, and saving it is refused', () => {
        expect(emptyRestForm().paginatorType).toBe('')
        expect(restApi.formErrors?.(blankForm())).toContain('pipelines.validation.paginatorRequired')
    })

    test('a config without a paginator opens with none chosen and writes none', () => {
        const cfg = { client: base, resources: oneResource }
        expect(restApi.toForm(cfg).rest?.paginatorType).toBe('')
        expect(roundTrip(cfg)).toEqual(cfg)
    })

    test('the selecting defaults do not choose one either', () => {
        expect(restApi.defaults?.rest?.paginatorType).toBe('')
    })
})

describe('rest_api: formErrors', () => {
    const ok = (): Partial<RestForm> => ({
        baseUrl: 'https://x',
        paginatorType: 'single_page',
        resources: [{ name: 'a', path: 'a', dataSelector: '', primaryKey: '' }],
    })

    test('a complete form has none', () => {
        expect(restApi.formErrors?.(restForm(ok()))).toEqual([])
    })

    test('names what is missing', () => {
        expect(restApi.formErrors?.(restForm({ ...ok(), baseUrl: '' }))).toEqual(['pipelines.validation.baseUrlRequired'])
        expect(restApi.formErrors?.(restForm({ ...ok(), resources: [] }))).toEqual(['pipelines.validation.resourcesRequired'])
        expect(
            restApi.formErrors?.(restForm({ ...ok(), resources: [{ name: 'a', path: ' ', dataSelector: '', primaryKey: '' }] })),
        ).toEqual(['pipelines.validation.resourceNamePathRequired'])
        expect(restApi.formErrors?.(restForm({ ...ok(), authType: 'http_basic', authSecret: 'password' }))).toEqual([
            'pipelines.validation.usernameRequired',
        ])
    })

    test("offset's limit is required and every number must be whole", () => {
        expect(restApi.formErrors?.(restForm({ ...ok(), paginatorType: 'offset' }))).toEqual([
            'pipelines.validation.paginatorFieldRequired',
        ])
        expect(
            restApi.formErrors?.(restForm({ ...ok(), paginatorType: 'offset', paginatorParams: { limit: 'ten' } })),
        ).toEqual(['pipelines.validation.paginatorFieldInteger'])
        expect(
            restApi.formErrors?.(restForm({ ...ok(), paginatorType: 'offset', paginatorParams: { limit: '50' } })),
        ).toEqual([])
    })
})

describe('rest_api: what the form cannot show opens as JSON', () => {
    const guided = { client: { ...base, paginator: page1 }, resources: oneResource }

    test.each([
        ['a per-resource write_disposition', { resources: [{ name: 'a', write_disposition: 'append', endpoint: { path: 'a' } }] }],
        ['incremental', { resources: [{ name: 'a', endpoint: { path: 'a', incremental: { cursor_path: 'id', initial_value: 0 } } }] }],
        ['endpoint params', { resources: [{ name: 'a', endpoint: { path: 'a', params: { status: 'open' } } }] }],
        ['endpoint headers', { resources: [{ name: 'a', endpoint: { path: 'a', headers: { Accept: 'text/csv' } } }] }],
        ['a resolve parameter', { resources: [{ name: 'a', endpoint: { path: 'a/{id}', params: { id: { type: 'resolve', resource: 'b', field: 'id' } } } }] }],
        ['resource_defaults', { resource_defaults: { primary_key: 'id' } }],
        ['client headers', { client: { ...base, headers: { 'X-Tenant': 't' } } }],
        ['an unknown top-level key', { something_new: true }],
        ['an unknown client key', { client: { ...base, timeout: 30 } }],
        ['an unknown paginator key', { client: { ...base, paginator: { type: 'page_number', stop_after_empty_page: false } } }],
        ['a paginator the form has no entry for', { client: { ...base, paginator: { type: 'header_cursor' } } }],
        ['oauth2 auth', { client: { ...base, auth: { type: 'oauth2_client_credentials', client_id: 'c', client_secret: { $secret: 's' }, access_token_url: 'https://x/token' } } }],
        ['auth with a plain-string secret', { client: { ...base, auth: { type: 'bearer', token: 'oops' } } }],
        ['bare-string auth', { client: { ...base, auth: 'bearer' } }],
        ['a $secret user name', { client: { ...base, auth: { type: 'http_basic', username: { $secret: 'u' }, password: { $secret: 'p' } } } }],
        ['an api_key in a cookie', { client: { ...base, auth: { type: 'api_key', location: 'cookie', api_key: { $secret: 'k' } } } }],
        ['a non-integer page number', { client: { ...base, paginator: { type: 'page_number', base_page: '1' } } }],
        ['a key with a comma in it', { resources: [{ name: 'a', primary_key: ['a,b'] }] }],
        ['an unnamed resource', { resources: [{ endpoint: { path: 'a' } }] }],
        ['resources that are not a list', { resources: 'users' }],
        ['a paginator named like an Object built-in', { client: { ...base, paginator: 'constructor' } }],
        ['a paginator type named like an Object built-in', { client: { ...base, paginator: { type: 'toString' } } }],
        ['an empty api_key name', { client: { ...base, auth: { type: 'api_key', name: '', api_key: { $secret: 'k' } } } }],
        ['an empty basic-auth user name', { client: { ...base, auth: { type: 'http_basic', username: '', password: { $secret: 'p' } } } }],
        ['an empty paginator string', { client: { ...base, paginator: { type: 'cursor', cursor_param: '' } } }],
        ['an empty endpoint path', { resources: [{ name: 'a', endpoint: { path: '' } }] }],
        ['a padded resource name', { resources: [{ name: ' a ', endpoint: { path: 'a' } }] }],
        ['a padded endpoint path', { resources: [{ name: 'a', endpoint: 'a ' }] }],
    ])('%s', (_, over) => {
        const cfg = { ...guided, ...over }
        expect(restApi.isGuidable(cfg)).toBe(false)
        const out = unpackSourceConfig('rest_api', JSON.stringify(cfg))
        expect(out.advanced).toBe(true)
        expect(JSON.parse(out.raw)).toEqual(cfg)
    })
})

describe('rest_api: the old flat shape', () => {
    const old = {
        base_url: 'https://jsonplaceholder.typicode.com',
        resources: [{ name: 'posts', endpoint: '/posts' }],
        auth_method: 'bearer',
        pagination: 'none',
    }

    test('is detected by any of its top-level keys', () => {
        expect(isOldShape(old)).toBe(true)
        for (const k of ['base_url', 'auth_method', 'pagination', 'params', 'paginator', 'primary_key', 'write_disposition', 'incremental']) {
            expect(isOldShape({ [k]: 'x' })).toBe(true)
        }
        expect(isOldShape(CONTRACT_EXAMPLE)).toBe(false)
    })

    test('opens in JSON, unconverted, with a note', () => {
        const out = unpackSourceConfig('rest_api', JSON.stringify(old))
        expect(out.advanced).toBe(true)
        expect(out.fields).toEqual({})
        expect(JSON.parse(out.raw)).toEqual(old)
        expect(restApi.configNotice?.(old)).toBe('pipelinesUi.wizard.configure.rest.oldFormat')
        expect(restApi.configNotice?.(CONTRACT_EXAMPLE)).toBeNull()
    })

    test('cannot be switched into the guided form', () => {
        expect(guidedFieldsFromText(blankForm({ sourceConfigRaw: JSON.stringify(old) }))).toBeNull()
    })
})

describe('rest_api: secrets', () => {
    const guidedBearer = () =>
        restForm({
            baseUrl: 'https://x',
            authType: 'bearer',
            authSecret: 'token',
            paginatorType: 'single_page',
            resources: [{ name: 'a', path: 'a', dataSelector: '', primaryKey: '' }],
        })

    test('a guided auth writes a reference, and its value only into the credentials', () => {
        const form = guidedBearer()
        form.secretValues = { token: 'tok-VALUE-123' }
        const config = buildSourceConfig(form, false)
        expect((config as { client: { auth: unknown } }).client.auth).toEqual({ type: 'bearer', token: { $secret: 'token' } })
        expect(JSON.stringify(config)).not.toContain('tok-VALUE-123')
        expect(buildCredentials(form, false)).toEqual({ secrets: { token: 'tok-VALUE-123' } })
    })

    test('no secret value lands in the source config for any guided auth', () => {
        for (const [authType, authSecret] of [['bearer', 'token'], ['api_key', 'api_key'], ['http_basic', 'password']] as const) {
            const form = restForm({ baseUrl: 'https://x', authType, authSecret, basicUsername: 'u', paginatorType: 'single_page' })
            form.secretValues = { [authSecret]: 'NEVER-IN-CONFIG' }
            expect(JSON.stringify(buildSourceConfig(form, false))).not.toContain('NEVER-IN-CONFIG')
            expect(guidedConfigText(form)).not.toContain('NEVER-IN-CONFIG')
            expect(buildCredentials(form, false)).toEqual({ secrets: { [authSecret]: 'NEVER-IN-CONFIG' } })
        }
    })

    test('the names come from the JSON editor too, from anywhere in the config', () => {
        const form = blankForm({
            sourceConfigRaw: JSON.stringify({
                client: { base_url: 'https://x', headers: { Authorization: { $secret: 'auth_header' } } },
                resources: [{ name: 'a', endpoint: { path: 'a', params: { api_key: { $secret: 'key' } } } }],
            }),
            secretValues: { key: 'k1' },
        })
        expect(secretNamesFor(form, true)).toEqual(['auth_header', 'key'])
        expect(missingSecrets(form, true)).toEqual(['auth_header'])
        expect(buildCredentials(form, true)).toEqual({ secrets: { key: 'k1' } })
    })

    test('a secret named like an Object built-in is not typed until it is', () => {
        const form = blankForm({
            sourceConfigRaw: JSON.stringify({ client: { auth: { type: 'bearer', token: { $secret: 'constructor' } } } }),
        })
        expect(missingSecrets(form, true)).toEqual(['constructor'])
        expect(buildCredentials(form, true)).toEqual({})
        form.secretValues = { constructor: 'c' } as Record<string, string>
        expect(buildCredentials(form, true)).toEqual({ secrets: { constructor: 'c' } })
    })

    test('a JSON config still being typed refers to nothing', () => {
        expect(secretNamesFor(blankForm({ sourceConfigRaw: '{"client":' }), true)).toEqual([])
    })

    test('nothing typed: no credentials provided, so an update keeps what is stored', () => {
        const form = guidedBearer()
        expect(credentialsProvided(form, false)).toBe(false)
        expect(buildCredentials(form, false)).toEqual({})
        form.secretValues = { token: 't' }
        expect(credentialsProvided(form, false)).toBe(true)
    })

    test('a value for a name the config no longer refers to is not sent', () => {
        const form = guidedBearer()
        form.secretValues = { api_key: 'stale', token: '' }
        expect(credentialsProvided(form, false)).toBe(false)
        expect(buildCredentials(form, false)).toEqual({})
    })

    test('the raw credentials textarea is never sent for rest_api', () => {
        // A leftover from another type, or a hand-typed origins list.
        const form = guidedBearer()
        form.credentialsRaw = '{"api_key":"old","origins":["https://evil.example"]}'
        expect(buildCredentials(form, false)).toEqual({})
        expect(credentialsProvided(form, false)).toBe(false)
        form.secretValues = { token: 't' }
        expect(buildCredentials(form, true)).toEqual({})
        expect(buildCredentials(form, false)).toEqual({ secrets: { token: 't' } })
    })
})

describe('switching between the guided form and JSON', () => {
    test('to JSON shows the config the form would save', () => {
        const form = restForm({ baseUrl: 'https://x', paginatorType: 'single_page' })
        form.sourceConfigRaw = '{"client":{"base_url":"https://stale"},"resources":[]}'
        expect(JSON.parse(guidedConfigText(form))).toEqual({ client: { base_url: 'https://x', paginator: { type: 'single_page' } }, resources: [] })
    })

    test('back to guided takes what the editor says', () => {
        const form = blankForm({ sourceConfigRaw: JSON.stringify(CONTRACT_EXAMPLE) })
        const fields = guidedFieldsFromText(form)
        expect(fields?.rest?.baseUrl).toBe('https://api.example.com/v1/')
        expect(restApi.toConfig(blankForm(fields ?? {}))).toEqual(CONTRACT_EXAMPLE)
    })

    test('an empty editor is an empty form', () => {
        expect(guidedFieldsFromText(blankForm({ sourceConfigRaw: '' }))).toEqual({ rest: emptyRestForm() })
    })

    test('is refused for invalid JSON or what the form cannot hold', () => {
        expect(guidedFieldsFromText(blankForm({ sourceConfigRaw: '{"client":' }))).toBeNull()
        expect(guidedFieldsFromText(blankForm({ sourceConfigRaw: '{"resource_defaults":{}}' }))).toBeNull()
    })
})
