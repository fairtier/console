import { describe, expect, test } from 'bun:test'
import {
    buildCredentials,
    buildSourceConfig,
    credentialsPlaceholder,
    credentialsProvided,
    formFieldFor,
    googleScopeFor,
    guidedCarryRefused,
    guidedCredentialsFromText,
    guidedCredentialsText,
    isValidJson,
    unpackSourceConfig,
} from './pipelineConfig'
import { emptyRestForm, type PipelineForm } from './pipelineSources'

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

describe('isValidJson', () => {
    test('blank counts as valid — it means "nothing supplied"', () => {
        expect(isValidJson('')).toBe(true)
        expect(isValidJson('   \n ')).toBe(true)
    })

    test('accepts an object and rejects a truncated one', () => {
        expect(isValidJson('{"a":1}')).toBe(true)
        expect(isValidJson('{"a":')).toBe(false)
    })
})

describe('buildSourceConfig', () => {
    test('a guided type builds from its fields', () => {
        const cfg = buildSourceConfig(blankForm({ rest: { ...emptyRestForm(), baseUrl: 'https://api.example.com' } }), false)
        expect(cfg).toEqual({ client: { base_url: 'https://api.example.com' }, resources: [] })
    })

    test('advanced JSON wins over the guided fields', () => {
        const form = blankForm({
            rest: { ...emptyRestForm(), baseUrl: 'https://ignored' },
            sourceConfigRaw: '{"client":{"base_url":"https://typed"}}',
        })
        expect(buildSourceConfig(form, true)).toEqual({ client: { base_url: 'https://typed' } })
    })

    test('a type with no guided form uses the raw editor whatever the toggle says', () => {
        const form = blankForm({ sourceKey: 'filesystem', sourceConfigRaw: '{"bucket_url":"s3://b"}' })
        expect(buildSourceConfig(form, false)).toEqual({ bucket_url: 's3://b' })
    })

    test('an empty raw editor means an empty config, not a parse error', () => {
        expect(buildSourceConfig(blankForm({ sourceKey: 'filesystem' }), false)).toEqual({})
    })

    test('throws on unparseable JSON rather than saving something the box cannot read', () => {
        const form = blankForm({ sourceKey: 'filesystem', sourceConfigRaw: '{oops' })
        expect(() => buildSourceConfig(form, false)).toThrow()
    })
})

describe('buildCredentials', () => {
    const sheets = (over: Partial<PipelineForm> = {}) => blankForm({ sourceKey: 'google_sheets', ...over })

    test('a Google connection is sent as a reference, not a secret', () => {
        // The point of the connection: the backend resolves the refresh token
        // at render time, so reconnecting once in Integrations fixes every
        // pipeline that references it.
        expect(buildCredentials(sheets({ connectionId: 'conn-1' }))).toEqual({
            oauth: { connection_id: 'conn-1' },
        })
    })

    test('the connection wins over a one-shot grant and a pasted key', () => {
        const form = sheets({ connectionId: 'conn-1', oauthGrantId: 'g-1', credentialsRaw: '{"service_account_key":{}}' })
        expect(buildCredentials(form)).toEqual({ oauth: { connection_id: 'conn-1' } })
    })

    test('a one-shot grant is the fallback for a plane without connections', () => {
        expect(buildCredentials(sheets({ oauthGrantId: 'g-1' }))).toEqual({ oauth: { grant_id: 'g-1' } })
    })

    test('a service-account key is the fallback below that', () => {
        expect(buildCredentials(sheets({ credentialsRaw: '{"service_account_key":{"x":1}}' }))).toEqual({
            service_account_key: { x: 1 },
        })
    })

    test('a non-Google source ignores any stray connection reference', () => {
        // Selecting another type clears these, but the precedence must not
        // depend on that having happened: a filesystem pipeline must never be
        // saved with an oauth credential.
        const form = blankForm({
            sourceKey: 'filesystem',
            connectionId: 'conn-1',
            oauthGrantId: 'g-1',
            credentialsRaw: '{"access_key_id":"k"}',
        })
        expect(buildCredentials(form)).toEqual({ access_key_id: 'k' })
    })

    test('nothing supplied is an empty object, not a parse error', () => {
        expect(buildCredentials(blankForm())).toEqual({})
    })

    test('a duckdb/gdrive pipeline sends the same connection reference', () => {
        // The half that was missing: the backend has accepted this envelope on
        // duckdb since workspace-api v0.32.0, but the Console could only offer
        // a JSON box to paste a refresh token into.
        const form = blankForm({
            sourceKey: 'duckdb',
            sourceConfigRaw: '{"extension":"gdrive","tables":[{"name":"invoices","query":"SELECT 1"}]}',
            connectionId: 'conn-1',
        })
        expect(buildCredentials(form)).toEqual({ oauth: { connection_id: 'conn-1' } })
    })

    test('a duckdb pipeline on another extension never sends one', () => {
        const form = blankForm({
            sourceKey: 'duckdb',
            sourceConfigRaw: '{"extension":"mysql","attach":"host=db"}',
            connectionId: 'conn-1',
            credentialsRaw: '{"attach_params":{"password":"p"}}',
        })
        expect(buildCredentials(form)).toEqual({ attach_params: { password: 'p' } })
    })
})

describe('buildCredentials — named fields', () => {
    const mysql = (over: Partial<PipelineForm> = {}) =>
        blankForm({ sourceKey: 'duckdb/mysql', dbHost: 'db.internal', dbDatabase: 'shop', ...over })

    test('a declared password lands where the worker fills the template from', () => {
        expect(buildCredentials(mysql({ dbPassword: 's3cret' }))).toEqual({
            attach_params: { password: 's3cret' },
        })
    })

    test('a blank password sends nothing, which on update means keep existing', () => {
        expect(buildCredentials(mysql())).toEqual({})
        expect(credentialsProvided(mysql())).toBe(false)
        expect(credentialsProvided(mysql({ dbPassword: 's3cret' }))).toBe(true)
    })

    test('advanced JSON hands the credentials back to the textarea', () => {
        // A hand-written ATTACH template can carry placeholders no named field
        // knows about, so the raw editor has to win there — the same rule the
        // config half follows.
        const form = mysql({ dbPassword: 'ignored', credentialsRaw: '{"attach_params":{"user":"u","password":"p"}}' })
        expect(buildCredentials(form, true)).toEqual({ attach_params: { user: 'u', password: 'p' } })
        expect(buildCredentials(form, false)).toEqual({ attach_params: { password: 'ignored' } })
    })

    test('a source with no credentials card sends none, whatever is left in the box', () => {
        // A PDF at a public URL needs nothing, so the wizard shows it no
        // Credentials card — and what another source type left in the raw
        // field must not be saved as this pipeline's credentials.
        const form = blankForm({ sourceKey: 'duckdb/pdf', credentialsRaw: '{"api_key":"left over"}' })
        expect(buildCredentials(form)).toEqual({})
        expect(credentialsProvided(form)).toBe(false)
    })
})

describe('guided form and credentials editor: one credential', () => {
    const forms = {
        mysql: { sourceKey: 'duckdb/mysql', shape: (p: string) => ({ attach_params: { password: p } }) },
        mssql: { sourceKey: 'duckdb/mssql', shape: (p: string) => ({ attach_params: { password: p } }) },
        postgres: { sourceKey: 'sql_database', shape: (p: string) => ({ password: p }) },
    }
    for (const [name, { sourceKey, shape }] of Object.entries(forms)) {
        test(`${name}: a typed password goes to the editor, and comes back`, () => {
            const form = blankForm({ sourceKey, dbPassword: 'pw-1', credentialsRaw: '{"stale": true}' })
            Object.assign(form, guidedCredentialsText(form))
            expect(form.dbPassword).toBe('')
            expect(JSON.parse(form.credentialsRaw)).toEqual(shape('pw-1'))
            expect(buildCredentials(form, true)).toEqual(shape('pw-1'))

            form.credentialsRaw = JSON.stringify(shape('pw-2'))
            const back = guidedCredentialsFromText(form)
            expect(back).toEqual({ credentialsRaw: '', dbPassword: 'pw-2' })
            Object.assign(form, back)
            expect(buildCredentials(form, false)).toEqual(shape('pw-2'))
        })

        test(`${name}: nothing typed is an empty editor, and an empty editor an empty field`, () => {
            const form = blankForm({ sourceKey, credentialsRaw: '{"stale": true}' })
            Object.assign(form, guidedCredentialsText(form))
            expect(form.credentialsRaw).toBe('')
            expect(credentialsProvided(form, true)).toBe(false)
            expect(guidedCredentialsFromText(form)).toEqual({ credentialsRaw: '', dbPassword: '' })
            expect(guidedCredentialsFromText(blankForm({ sourceKey, credentialsRaw: '{}' }))).toEqual({ credentialsRaw: '', dbPassword: '' })
        })

        test(`${name}: what the form has no field for keeps the editor`, () => {
            for (const raw of ['{"password":', '[]', '{"user": "u"}', JSON.stringify({ ...shape('p'), extra: 1 })]) {
                expect(guidedCredentialsFromText(blankForm({ sourceKey, credentialsRaw: raw }))).toBeNull()
            }
        })

        test(`${name}: the guided form never sends what is left in the editor`, () => {
            const form = blankForm({ sourceKey, credentialsRaw: '{"left": "over"}' })
            expect(buildCredentials(form, false)).toEqual({})
            expect(credentialsProvided(form, false)).toBe(false)
            expect(buildCredentials(form, true)).toEqual({ left: 'over' })
        })
    }

    test('a source whose editor is the same in both modes carries nothing', () => {
        for (const sourceKey of ['rest_api', 'google_sheets', 'duckdb/pdf']) {
            const form = blankForm({ sourceKey, credentialsRaw: '{"kept": true}' })
            expect(guidedCredentialsText(form)).toEqual({})
            expect(guidedCredentialsFromText(form)).toEqual({})
        }
    })

    test('a PostgreSQL pipeline keeping its connection string asks for that shape', () => {
        const keep = { keepCredentials: true }
        const legacy = blankForm({ sourceKey: 'sql_database', sourceConfigRaw: '{"backend": "pyarrow", "tables": ["orders"]}' })
        expect(credentialsPlaceholder(legacy, true, keep)).toContain('"connection_string"')
        // All tables, no backend: still the older shape.
        expect(credentialsPlaceholder({ ...legacy, sourceConfigRaw: '{}' }, true, keep)).toContain('"connection_string"')
        expect(guidedCredentialsFromText({ ...legacy, credentialsRaw: '{"connection_string": "postgresql://u:p@h/db"}' })).toBeNull()
        // A connection in the editor, a new pipeline, a split one: the password.
        expect(credentialsPlaceholder({ ...legacy, sourceConfigRaw: '{"host": "db.example.com"}' }, true, keep)).toBe('{"password": "…"}')
        expect(credentialsPlaceholder(blankForm({ sourceKey: 'sql_database', sourceConfigRaw: '{}' }), true)).toBe('{"password": "…"}')
        const split = blankForm({ sourceKey: 'sql_database', sqlStoredConnection: { host: 'h', port: 0, database: '', username: 'u', sslmode: '' } })
        expect(credentialsPlaceholder(split, true, keep)).toBe('{"password": "…"}')
        expect(credentialsPlaceholder(blankForm({ sourceKey: 'duckdb/mysql' }), true)).toBe('{"attach_params": {"password": "…"}}')
    })

    test('a password is not carried into the kept connection string, which shows no field for it', () => {
        const keep = { keepCredentials: true }
        const kept = blankForm({ sourceKey: 'sql_database', sqlStoredConnection: null, sqlConvert: false })
        expect(guidedCarryRefused({ ...kept, dbPassword: 'x' }, keep)).toBe(true)
        expect(guidedCarryRefused(kept, keep)).toBe(false)
        // Converting to fields shows the password: carried.
        expect(guidedCarryRefused({ ...kept, sqlConvert: true, dbPassword: 'x' }, keep)).toBe(false)
        // A new pipeline keeps nothing.
        expect(guidedCarryRefused({ ...kept, dbPassword: 'x' })).toBe(false)
        expect(guidedCarryRefused(blankForm({ sourceKey: 'duckdb/mysql', dbPassword: 'x' }), keep)).toBe(false)
    })
})

describe('googleScopeFor', () => {
    test('names what the source reads, so the consent can ask for just that', () => {
        expect(googleScopeFor(blankForm({ sourceKey: 'google_sheets' }))).toBe('sheets')
        expect(googleScopeFor(blankForm())).toBe('')
    })

    test('a duckdb variant knows its own answer without reading the config', () => {
        // The picker already said which system this is; only the advanced
        // entry still has to look inside the JSON.
        expect(googleScopeFor(blankForm({ sourceKey: 'duckdb/gdrive' }))).toBe('drive')
        expect(googleScopeFor(blankForm({ sourceKey: 'duckdb/mysql' }))).toBe('')
    })

    test('reads the duckdb answer out of its config', () => {
        const duck = (raw: string) => googleScopeFor(blankForm({ sourceKey: 'duckdb', sourceConfigRaw: raw }))
        expect(duck('{"extension":"gdrive"}')).toBe('drive')
        expect(duck('{"extension":"mysql"}')).toBe('')
    })

    test('a config still being typed claims nothing rather than throwing', () => {
        // The editor is a textarea: every keystroke is a parse attempt, and
        // most of them are half a config.
        const duck = (raw: string) => googleScopeFor(blankForm({ sourceKey: 'duckdb', sourceConfigRaw: raw }))
        expect(duck('{"extension": "gdri')).toBe('')
        expect(duck('')).toBe('')
        expect(duck('[1,2]')).toBe('')
    })
})

describe('credentialsProvided', () => {
    // On update, empty credentials mean "keep what is stored". Answering true
    // for an untouched form would overwrite a working credential with {}.
    test('false for an untouched form', () => {
        expect(credentialsProvided(blankForm())).toBe(false)
        expect(credentialsProvided(blankForm({ credentialsRaw: '   ' }))).toBe(false)
    })

    test('true for each of the three ways to supply one', () => {
        expect(credentialsProvided(blankForm({ sourceKey: 'google_sheets', connectionId: 'conn-1' }))).toBe(true)
        expect(credentialsProvided(blankForm({ sourceKey: 'google_sheets', oauthGrantId: 'g-1' }))).toBe(true)
        expect(credentialsProvided(blankForm({ sourceKey: 'filesystem', credentialsRaw: '{"access_key_id":"k"}' }))).toBe(true)
    })
})

describe('unpackSourceConfig', () => {
    // One function now serves both entry points — opening a pipeline to edit
    // and applying an AI draft. They must land on the same form.
    test('a guidable config fills the guided fields and stays out of JSON mode', () => {
        const out = unpackSourceConfig('rest_api', '{"client":{"base_url":"https://x"},"resources":["users"]}')
        expect(out.advanced).toBe(false)
        expect(out.fields).toEqual({
            rest: {
                ...emptyRestForm(),
                baseUrl: 'https://x',
                resources: [{ name: 'users', path: 'users', dataSelector: '', primaryKey: '' }],
            },
        })
    })

    test('a config the form cannot render opens the JSON editor', () => {
        const cfg = { client: { base_url: 'https://x', headers: { Accept: 'application/json' } }, resources: ['users'] }
        const out = unpackSourceConfig('rest_api', JSON.stringify(cfg))
        expect(out.advanced).toBe(true)
        expect(out.fields).toEqual({})
        // …and the JSON editor gets the whole config, pretty-printed, so the
        // key that caused the fallback is right there to edit.
        expect(JSON.parse(out.raw)).toEqual(cfg)
        expect(out.raw).toContain('\n')
    })

    test('an unknown source type opens the JSON editor rather than nothing', () => {
        const out = unpackSourceConfig('clickhouse', '{"dsn":"…"}')
        expect(out.advanced).toBe(true)
        expect(JSON.parse(out.raw)).toEqual({ dsn: '…' })
    })

    test('file_upload keeps its config but never switches into JSON mode', () => {
        // The platform-managed file list is not hand-edited; the wizard shows
        // the file drop where the editor would be. The raw is kept so saving
        // round-trips the list instead of erasing it.
        const out = unpackSourceConfig('file_upload', '{"files":[{"name":"a.csv"}]}')
        expect(out.advanced).toBe(false)
        expect(JSON.parse(out.raw)).toEqual({ files: [{ name: 'a.csv' }] })
    })

    test('an empty config leaves the editor empty, not showing "{}"', () => {
        expect(unpackSourceConfig('rest_api', '').raw).toBe('{}')
        expect(unpackSourceConfig('filesystem', '').raw).toBe('')
    })

    test('a duckdb config opens on the variant that owns it', () => {
        // The path most users arrive by: an AI draft naming the mysql
        // extension has to land on the MySQL form, not in a JSON box.
        const saved = JSON.stringify({
            extension: 'mysql',
            attach: 'host=db.internal port=3306 user=readonly database=shop password={password}',
            tables: [{ name: 'orders', cursor_column: 'updated_at' }],
        })
        const out = unpackSourceConfig('duckdb', saved)
        expect(out.key).toBe('duckdb/mysql')
        expect(out.advanced).toBe(false)
        expect(out.fields.dbHost).toBe('db.internal')
        expect(out.fields.tables).toEqual([
            { name: 'orders', query: '', cursorColumn: 'updated_at', primaryKey: '' },
        ])
    })

    test('a duckdb config no variant can render still names its variant', () => {
        // The tile stays right even when the form cannot hold the config: the
        // user sees MySQL and the JSON editor, not "DuckDB extension".
        const out = unpackSourceConfig(
            'duckdb',
            JSON.stringify({ extension: 'mysql', attach: 'host=db ssl_mode=REQUIRED password={password}' }),
        )
        expect(out.key).toBe('duckdb/mysql')
        expect(out.advanced).toBe(true)
    })

    test('an extension with no form of its own falls to the advanced entry', () => {
        const out = unpackSourceConfig('duckdb', JSON.stringify({ extension: 'oracle_scanner', tables: [] }))
        expect(out.key).toBe('duckdb')
        expect(out.advanced).toBe(true)
    })

    test('the guided form always wins back a config that fits it', () => {
        // The regression this guards: a pipeline saved from the guided form
        // must reopen in the guided form, not fall to advanced JSON.
        const saved = JSON.stringify({
            spreadsheet_url_or_id: 'abc',
            range_names: ['Sheet1'],
        })
        expect(unpackSourceConfig('google_sheets', saved).advanced).toBe(false)
    })
})

describe('formFieldFor', () => {
    test('routes the guided fields to their own inputs', () => {
        expect(formFieldFor('client.base_url')).toBe('baseUrl')
        expect(formFieldFor('spreadsheet_url_or_id')).toBe('spreadsheet')
        expect(formFieldFor('range_names')).toBe('rangeNames')
    })

    test('strips array indices so a per-resource violation finds the chip list', () => {
        expect(formFieldFor('resources')).toBe('resources')
        expect(formFieldFor('resources[0].endpoint')).toBe('resources')
        expect(formFieldFor('resources[3].name')).toBe('resources')
        expect(formFieldFor('resources[1].endpoint.path')).toBe('resources')
        expect(formFieldFor('resources[1].primary_key')).toBe('resources')
    })

    test('routes rest_api auth, paginator and secret violations to their controls', () => {
        expect(formFieldFor('client.auth.username')).toBe('auth')
        expect(formFieldFor('client.paginator')).toBe('paginator')
        expect(formFieldFor('client.paginator.limit')).toBe('paginator')
        // A secret's own error goes under its own input in the Credentials card…
        expect(formFieldFor('secrets.api_key')).toBe('secrets.api_key')
        // …and one about the secrets as a whole under the card itself.
        expect(formFieldFor('secrets')).toBe('credentialsRaw')
        // The old flat shape's keys have no field any more: the JSON editor.
        expect(formFieldFor('base_url')).toBe('sourceConfigRaw')
    })

    test('routes every credential path to the one credentials box', () => {
        for (const p of [
            'connection_string', 'access_key_id', 'secret_access_key', 'service_account_key',
            // sql_database's connection and password, shown in the same card
            'host', 'port', 'database', 'username', 'sslmode', 'password',
        ]) {
            expect(formFieldFor(p)).toBe('credentialsRaw')
        }
    })

    test('routes an oauth violation to the connection picker', () => {
        // "This account is not authorized for Drive" is about the account the
        // picker chose; inside the collapsed advanced textarea nobody sees it.
        expect(formFieldFor('oauth')).toBe('connectionId')
    })

    test('routes the duckdb violations to the controls that caused them', () => {
        // "extension is not supported" is about the tile the user picked;
        // "tables[0].name is required" is about a row in the table list.
        expect(formFieldFor('extension')).toBe('sourceKey')
        expect(formFieldFor('attach')).toBe('attach')
        expect(formFieldFor('tables')).toBe('tables')
        expect(formFieldFor('tables[0].name')).toBe('tables')
        expect(formFieldFor('tables[2].cursor_column')).toBe('tables')
        expect(formFieldFor('attach_params')).toBe('dbPassword')
    })

    test('routes the dataset name to the destination field', () => {
        expect(formFieldFor('dataset_name')).toBe('datasetName')
    })

    test('falls back to the source-config editor for everything else', () => {
        for (const p of ['bucket_url', 'tables_config.name', 'incremental.cursor_path', 'wat']) {
            expect(formFieldFor(p)).toBe('sourceConfigRaw')
        }
    })

    test('every mapping names a real form field', () => {
        // The wizard renders an error only where a field with this id exists;
        // a typo here is an error that disappears.
        const known = new Set([
            'baseUrl', 'resources', 'auth', 'paginator', 'spreadsheet', 'rangeNames',
            'credentialsRaw', 'sourceConfigRaw', 'datasetName', 'connectionId',
            'sourceKey', 'attach', 'tables', 'dbPassword',
        ])
        const paths = [
            'base_url', 'client.base_url', 'client.auth', 'client.paginator.cursor_path',
            'resources', 'resources[0].name', 'resources[0].endpoint', 'resources[0].endpoint.path',
            'spreadsheet_url_or_id', 'range_names', 'connection_string', 'access_key_id',
            'secret_access_key', 'service_account_key', 'oauth', 'dataset_name', 'bucket_url',
            'extension', 'attach', 'tables', 'tables[0].name', 'tables[0].query',
            'tables[0].cursor_column', 'tables[0].primary_key', 'attach_params',
            'attach_params.password', 'host', 'port', 'database', 'username', 'sslmode', 'password',
        ]
        for (const p of paths) expect(known.has(formFieldFor(p))).toBe(true)
    })
})
