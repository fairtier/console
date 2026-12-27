import { describe, expect, test } from 'bun:test'
import Ajv2020 from 'ajv/dist/2020'
import { buildCredentials, buildSourceConfig, credentialsProvided, guidedFieldsFromText, guidedConfigText, unpackSourceConfig } from '../pipelineConfig'
import { emptyRestForm, keepsConnectionString, passwordRequired, sourceFor, sourceForKey } from './index'
import type { PipelineForm } from './types'

/** A blank wizard form, as the view initializes it. */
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

const pg = sourceForKey('sql_database')

/** A new pipeline the way the wizard starts one: the type picked, its defaults applied. */
function picked(over: Partial<PipelineForm> = {}): PipelineForm {
    return blankForm({ sourceKey: 'sql_database', ...structuredClone(pg.defaults), ...over })
}

const filled = (over: Partial<PipelineForm> = {}) =>
    picked({
        dbHost: 'db.example.com',
        dbDatabase: 'shop',
        dbUser: 'readonly',
        dbPassword: 's3cret',
        sqlTables: ['orders', 'customers'],
        ...over,
    })

/** An edit of a saved pipeline, the way the wizard loads one (applySourceConfig). */
function loaded(cfg: Record<string, unknown>): PipelineForm {
    const unpacked = unpackSourceConfig('sql_database', JSON.stringify(cfg))
    return blankForm({ sourceKey: 'sql_database', ...unpacked.fields, ...unpacked.stored, sourceConfigRaw: unpacked.raw })
}

// The published schema of a pipeline file (workspace-api schemas/), copied
// from the pinned tag by `make proto` and drift-checked with the stubs.
const schema = (await Bun.file(new URL('../../api/gen/pipeline.schema.json', import.meta.url)).json()) as object
const validateFile = new Ajv2020({ strict: false, allErrors: true }).compile(schema)

/** The pipeline file a save of this form writes, as workspace-api lays it out. */
function fileFor(form: PipelineForm): Record<string, unknown> {
    return {
        display_name: 'Shop orders',
        dlt_name: 'shop-orders',
        source_type: sourceForKey(form.sourceKey).id,
        source_config: buildSourceConfig(form, false),
        dataset_name: 'raw_shop',
        write_disposition: form.writeDisposition,
        enabled: true,
    }
}

describe('PostgreSQL (sql_database)', () => {
    test('is a guided database tile that the box can probe', () => {
        expect(pg.id).toBe('sql_database')
        expect(pg.guided).toBe(true)
        expect(pg.group).toBe('databases')
        expect(pg.labelKey).toBe('pipelines.sourceTypes.sql_database')
        expect(sourceFor('sql_database')).toBe(pg)
    })

    test('the form saves a file the published schema accepts', () => {
        for (const form of [
            filled(),
            filled({ sqlTables: [] }),
            filled({ sqlBackend: 'sqlalchemy' }),
            filled({ sqlBackend: '' }),
            filled({ dbPort: '', dbDatabase: '', dbSslMode: 'verify-full' }),
            filled({ dbHost: '2001:db8::1' }),
            filled({ dbHost: '10.0.0.5', dbPort: '6543' }),
        ]) {
            const file = fileFor(form)
            const ok = validateFile(file)
            expect(validateFile.errors ?? []).toEqual([])
            expect(ok).toBe(true)
        }
    })

    test('the schema accepts a stored connection_string pipeline the form keeps', () => {
        // An edit that keeps a connection_string writes no connection key.
        const form = loaded({ backend: 'pyarrow', tables: ['orders'] })
        const file = fileFor(form)
        expect(validateFile(file)).toBe(true)
        expect(file.source_config).toEqual({ backend: 'pyarrow', tables: ['orders'] })
    })

    test('the schema check is real: it refuses a connection the server would', () => {
        // A host with no username: the password would go out as whatever
        // user the worker runs as.
        const file = fileFor(filled())
        delete (file.source_config as Record<string, unknown>).username
        expect(validateFile(file)).toBe(false)
        const listed = fileFor(filled())
        ;(listed.source_config as Record<string, unknown>).host = 'a.example.com,b.example.com'
        expect(validateFile(listed)).toBe(false)
    })

    test('the config holds the connection, the credentials the password alone', () => {
        const form = filled({ dbSslMode: 'require' })
        expect(buildSourceConfig(form, false)).toEqual({
            host: 'db.example.com',
            port: 5432,
            database: 'shop',
            username: 'readonly',
            sslmode: 'require',
            backend: 'pyarrow',
            tables: ['orders', 'customers'],
        })
        expect(JSON.stringify(buildSourceConfig(form, false))).not.toContain('s3cret')
        expect(buildCredentials(form, false)).toEqual({ password: 's3cret' })
    })

    test('the password is taken as typed; the names are trimmed', () => {
        const form = filled({ dbHost: ' db.example.com ', dbUser: ' readonly ', dbPassword: 'p@ss:w/o#rd ' })
        expect(buildSourceConfig(form, false)).toMatchObject({ host: 'db.example.com', username: 'readonly' })
        expect(buildCredentials(form, false)).toEqual({ password: 'p@ss:w/o#rd ' })
    })

    test('a blank port, database or sslmode is left out, never written as a default', () => {
        const cfg = buildSourceConfig(filled({ dbPort: '', dbDatabase: '', dbSslMode: '' }), false)
        expect(cfg).toEqual({ host: 'db.example.com', username: 'readonly', backend: 'pyarrow', tables: ['orders', 'customers'] })
    })

    test('no tables means every table: the key is left out, never []', () => {
        expect(buildSourceConfig(filled({ sqlTables: [] }), false)).not.toHaveProperty('tables')
    })

    test('a split pipeline opens with its connection filled in and the password blank', () => {
        const stored = { host: 'db.example.com', port: 6543, database: 'shop', username: 'readonly', sslmode: 'require', backend: 'pyarrow', tables: ['orders'] }
        expect(unpackSourceConfig('sql_database', JSON.stringify(stored)).advanced).toBe(false)
        const form = loaded(stored)
        expect([form.dbHost, form.dbPort, form.dbDatabase, form.dbUser, form.dbSslMode, form.dbPassword]).toEqual([
            'db.example.com', '6543', 'shop', 'readonly', 'require', '',
        ])
        const keep = { keepCredentials: true }
        // Untouched: nothing to send, nothing missing, and the file unchanged.
        expect(credentialsProvided(form, false)).toBe(false)
        expect(passwordRequired(form, keep)).toBe(false)
        expect(pg.formErrors?.(form, keep)).toEqual([])
        expect(buildSourceConfig(form, false)).toEqual(stored)
        // A table or backend change does not touch the binding.
        form.sqlTables.push('customers')
        form.sqlBackend = 'sqlalchemy'
        expect(pg.formErrors?.(form, keep)).toEqual([])
        // A new password alone is a password change.
        form.dbPassword = 'n3w'
        expect(buildCredentials(form, false)).toEqual({ password: 'n3w' })
    })

    test('changing any bound field asks for the password again, exactly as the server binds it', () => {
        const stored = { host: 'db.example.com', database: 'shop', username: 'readonly' }
        const keep = { keepCredentials: true }
        const open = () => loaded(stored)
        const changes: Partial<PipelineForm>[] = [
            { dbHost: 'db2.example.com' },
            // No port was stored (it binds as 0): writing 5432 in is a change.
            { dbPort: '5432' },
            { dbDatabase: 'other' },
            { dbDatabase: '' },
            { dbUser: 'admin' },
            { dbSslMode: 'require' },
        ]
        for (const change of changes) {
            const form = Object.assign(open(), change)
            expect(passwordRequired(form, keep)).toBe(true)
            expect(pg.formErrors?.(form, keep)).toEqual(['pipelines.validation.passwordRequired'])
            form.dbPassword = 's3cret'
            expect(pg.formErrors?.(form, keep)).toEqual([])
        }
        // Whitespace the save trims away is no change.
        const padded = Object.assign(open(), { dbHost: ' db.example.com ', dbUser: 'readonly ' })
        expect(passwordRequired(padded, keep)).toBe(false)
        // Changed and changed back: nothing to ask for.
        const back = open()
        back.dbHost = 'x.example.com'
        back.dbHost = 'db.example.com'
        expect(passwordRequired(back, keep)).toBe(false)
    })

    test('a look at the JSON editor does not move what the password is bound to', () => {
        const form = loaded({ host: 'db.example.com', username: 'readonly', tables: ['orders'] })
        const keep = { keepCredentials: true }
        form.dbHost = 'db2.example.com'
        // Guided -> JSON -> guided, the way SourceCard's toggle does it.
        form.sourceConfigRaw = guidedConfigText(form)
        const back = guidedFieldsFromText(form)
        expect(back).not.toBeNull()
        expect(back).not.toHaveProperty('sqlStoredConnection')
        Object.assign(form, back)
        expect(form.dbHost).toBe('db2.example.com')
        expect(passwordRequired(form, keep)).toBe(true)
    })

    test('a saved connection the form cannot show is still what the password is bound to', () => {
        // chunk_size opens the JSON editor; the binding is known all the same,
        // so the form reached from there does not claim a connection_string.
        const form = loaded({ host: 'db.example.com', username: 'readonly', chunk_size: 500 })
        expect(form.sqlStoredConnection).toEqual({ host: 'db.example.com', port: 0, database: '', username: 'readonly', sslmode: '' })
        expect(keepsConnectionString(form, { keepCredentials: true })).toBe(false)
    })

    test('a host added in the JSON editor to a connection_string pipeline is a conversion', () => {
        const form = loaded({ tables: ['orders'] })
        const keep = { keepCredentials: true }
        form.sourceConfigRaw = JSON.stringify({ host: 'db.example.com', username: 'readonly', tables: ['orders'] })
        Object.assign(form, guidedFieldsFromText(form))
        expect(keepsConnectionString(form, keep)).toBe(false)
        expect(pg.formErrors?.(form, keep)).toEqual(['pipelines.validation.passwordRequired'])
        // Clearing the host to retype it does not flip back to the kept string.
        form.dbHost = ''
        expect(keepsConnectionString(form, keep)).toBe(false)
    })

    test('empty connection keys beside a connection_string are no connection, as on the server', () => {
        for (const extra of [{ sslmode: '' }, { port: null }, { host: '' }]) {
            const form = loaded({ tables: ['orders'], ...extra })
            expect(form.sqlStoredConnection).toBeNull()
        }
    })

    test('a connection_string pipeline opens as that and keeps working untouched', () => {
        const form = loaded({ backend: 'pyarrow', tables: ['orders', 'customers'] })
        const keep = { keepCredentials: true }
        expect(form.sqlStoredConnection).toBeNull()
        expect(keepsConnectionString(form, keep)).toBe(true)
        expect(pg.formErrors?.(form, keep)).toEqual([])
        expect(credentialsProvided(form, false)).toBe(false)
        expect(buildSourceConfig(form, false)).toEqual({ backend: 'pyarrow', tables: ['orders', 'customers'] })
    })

    test('converting a connection_string pipeline asks for everything, password included', () => {
        const form = loaded({ tables: ['orders'] })
        const keep = { keepCredentials: true }
        Object.assign(form, { sqlConvert: true, dbPort: '5432' })
        expect(keepsConnectionString(form, keep)).toBe(false)
        expect(pg.formErrors?.(form, keep)).toEqual([
            'pipelines.validation.hostRequired',
            'pipelines.validation.userRequired',
            'pipelines.validation.passwordRequired',
        ])
        Object.assign(form, { dbHost: 'db.example.com', dbUser: 'readonly' })
        // The binding moves from the string to the fields: the server wants it.
        expect(pg.formErrors?.(form, keep)).toEqual(['pipelines.validation.passwordRequired'])
        form.dbPassword = 's3cret'
        expect(pg.formErrors?.(form, keep)).toEqual([])
        expect(buildSourceConfig(form, false)).toEqual({ host: 'db.example.com', port: 5432, username: 'readonly', tables: ['orders'] })
        expect(buildCredentials(form, false)).toEqual({ password: 's3cret' })
        // Never a connection_string from the form.
        expect(JSON.stringify(buildCredentials(form, false))).not.toContain('connection_string')
    })

    test('without stored credentials there is nothing to keep: the fields are asked for', () => {
        const form = loaded({ tables: ['orders'] })
        expect(keepsConnectionString(form, { keepCredentials: false })).toBe(false)
        expect(pg.formErrors?.(form, { keepCredentials: false })).toContain('pipelines.validation.hostRequired')
    })

    test('a host with a port, a scheme or a second host in it, and a port that is no number, are refused', () => {
        for (const dbHost of ['db.example.com:5433', 'postgres://db.example.com', 'user@db', 'db x', 'a,b', 'db_1.example.com']) {
            expect(pg.formErrors?.(filled({ dbHost }), { keepCredentials: false })).toEqual(['pipelines.validation.hostInvalid'])
        }
        expect(pg.formErrors?.(filled({ dbHost: '2001:db8::1' }), { keepCredentials: false })).toEqual([])
        for (const dbPort of ['abc', '54 32', '0', '70000']) {
            expect(pg.formErrors?.(filled({ dbPort }), { keepCredentials: false })).toEqual(['pipelines.validation.portInvalid'])
        }
        expect(pg.formErrors?.(filled({ dbPort: '' }), { keepCredentials: false })).toEqual([])
    })

    test('a new pipeline names what the save would refuse, before the save', () => {
        expect(pg.formErrors?.(picked(), { keepCredentials: false })).toEqual([
            'pipelines.validation.hostRequired',
            'pipelines.validation.userRequired',
            'pipelines.validation.passwordRequired',
        ])
        expect(pg.formErrors?.(filled(), { keepCredentials: false })).toEqual([])
        // The database is optional, as on the server: the user's default.
        expect(pg.formErrors?.(filled({ dbDatabase: '' }), { keepCredentials: false })).toEqual([])
    })

    test('a stored config round-trips through the form', () => {
        for (const cfg of [
            { backend: 'pyarrow', tables: ['orders', 'customers'] },
            { backend: 'sqlalchemy' },
            // Saved before backends existed: stays without one.
            { tables: ['orders'] },
            {},
            { host: 'db.example.com', username: 'readonly' },
            { host: '::1', port: 6543, database: 'my db', username: 'r@der', sslmode: 'disable', tables: ['orders'] },
        ]) {
            const unpacked = unpackSourceConfig('sql_database', JSON.stringify(cfg))
            expect(unpacked.advanced).toBe(false)
            expect(unpacked.key).toBe('sql_database')
            const form = blankForm({ sourceKey: 'sql_database', ...unpacked.fields })
            expect(buildSourceConfig(form, false)).toEqual(cfg)
        }
    })

    test('what the form cannot hold opens in the JSON editor', () => {
        for (const cfg of [
            // Per-table incremental, chunking: real options with no control here.
            { tables_config: [{ name: 'orders', incremental: { cursor_path: 'updated_at' } }] },
            { tables: ['orders'], chunk_size: 5000 },
            // `[]` has a meaning the form could only lose.
            { tables: [] },
            { tables: ['orders', 7] },
            // Saving would trim it: a rename nobody asked for.
            { tables: [' orders'] },
            { backend: 'connectorx' },
            { tables: ['orders'], schema: 'sales' },
            // Connections the server would refuse, or the form would rewrite.
            { host: 'db.example.com' },
            { port: 5432 },
            { host: 'db.example.com', username: 'readonly', port: '5432' },
            { host: 'db.example.com', username: 'readonly', port: 0 },
            { host: 'db.example.com', username: ' readonly' },
            { host: 'db.example.com', username: 'readonly', sslmode: 'on' },
            { host: 'db.example.com:5432', username: 'readonly' },
        ]) {
            const unpacked = unpackSourceConfig('sql_database', JSON.stringify(cfg))
            expect(unpacked.advanced).toBe(true)
            expect(JSON.parse(unpacked.raw)).toEqual(cfg)
        }
    })

    test('Advanced JSON hands credentials back to the textarea', () => {
        const form = filled({ credentialsRaw: '{"connection_string":"postgresql://a:b@h/d"}' })
        expect(buildCredentials(form, true)).toEqual({ connection_string: 'postgresql://a:b@h/d' })
    })
})
