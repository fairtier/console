import { describe, expect, test } from 'bun:test'
import Ajv2020 from 'ajv/dist/2020'
import { buildCredentials, buildSourceConfig, credentialsProvided, unpackSourceConfig } from '../pipelineConfig'
import { emptyRestForm, pgConnectionString, sourceFor, sourceForKey } from './index'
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
        ]) {
            const file = fileFor(form)
            const ok = validateFile(file)
            expect(validateFile.errors ?? []).toEqual([])
            expect(ok).toBe(true)
        }
    })

    test('the schema check is real: it refuses a key the form never writes', () => {
        const file = fileFor(filled())
        ;(file.source_config as Record<string, unknown>).host = 'db.example.com'
        expect(validateFile(file)).toBe(false)
    })

    test('the config holds tables and backend, nothing of the connection', () => {
        const cfg = buildSourceConfig(filled(), false)
        expect(cfg).toEqual({ backend: 'pyarrow', tables: ['orders', 'customers'] })
        const text = JSON.stringify(cfg)
        for (const part of ['db.example.com', 'shop', 'readonly', 's3cret']) expect(text).not.toContain(part)
    })

    test('no tables means every table: the key is left out, never []', () => {
        expect(buildSourceConfig(filled({ sqlTables: [] }), false)).toEqual({ backend: 'pyarrow' })
    })

    test('the whole connection goes into the credentials, as one URL', () => {
        expect(buildCredentials(filled(), false)).toEqual({
            connection_string: 'postgresql://readonly:s3cret@db.example.com:5432/shop',
        })
        expect(buildCredentials(filled({ dbSslMode: 'require', dbPort: '6543' }), false)).toEqual({
            connection_string: 'postgresql://readonly:s3cret@db.example.com:6543/shop?sslmode=require',
        })
    })

    test('the URL survives the characters a password has', () => {
        // SQLAlchemy percent-decodes user, password and database; unencoded,
        // an @ or a / in a password would move the host.
        const url = pgConnectionString({
            host: '::1',
            port: '',
            database: 'my db',
            user: 'r@der',
            password: 'p@ss:w/o#rd ',
            sslmode: '',
        })
        expect(url).toBe('postgresql://r%40der:p%40ss%3Aw%2Fo%23rd%20@[::1]/my%20db')
    })

    test('nothing typed on an edit keeps the stored connection', () => {
        // Opening an existing pipeline: the connection fields are blank.
        const fields = pg.toForm({ backend: 'pyarrow', tables: ['orders'] })
        const form = blankForm({ sourceKey: 'sql_database', ...fields })
        expect(credentialsProvided(form, false)).toBe(false)
        expect(pg.formErrors?.(form, { keepCredentials: true })).toEqual([])
    })

    test('typing any part of the connection replaces it, so all of it is asked for', () => {
        const form = blankForm({ sourceKey: 'sql_database', dbHost: 'db2.example.com' })
        expect(credentialsProvided(form, false)).toBe(true)
        expect(pg.formErrors?.(form, { keepCredentials: true })).toEqual([
            'pipelines.validation.databaseRequired',
            'pipelines.validation.userRequired',
            'pipelines.validation.passwordRequired',
        ])
    })

    test('a new port alone on an edit is a change, not ignored', () => {
        const form = blankForm({ sourceKey: 'sql_database', dbPort: '6543' })
        expect(credentialsProvided(form, false)).toBe(true)
        expect(pg.formErrors?.(form, { keepCredentials: true })).toContain('pipelines.validation.hostRequired')
    })

    test('a host with a port or a scheme in it, and a port that is no number, are refused', () => {
        for (const dbHost of ['db.example.com:5433', 'postgres://db.example.com', 'user@db', 'db x']) {
            expect(pg.formErrors?.(filled({ dbHost }), { keepCredentials: false })).toEqual(['pipelines.validation.hostInvalid'])
        }
        expect(pg.formErrors?.(filled({ dbHost: '2001:db8::1' }), { keepCredentials: false })).toEqual([])
        for (const dbPort of ['abc', '54 32', '0', '70000']) {
            expect(pg.formErrors?.(filled({ dbPort }), { keepCredentials: false })).toEqual(['pipelines.validation.portInvalid'])
        }
        expect(pg.formErrors?.(filled({ dbPort: '' }), { keepCredentials: false })).toEqual([])
    })

    test('a new pipeline names what the save would refuse, before the save', () => {
        // The prefilled port is not "typed": a fresh form is all missing.
        expect(pg.formErrors?.(picked(), { keepCredentials: false })).toEqual([
            'pipelines.validation.hostRequired',
            'pipelines.validation.databaseRequired',
            'pipelines.validation.userRequired',
            'pipelines.validation.passwordRequired',
        ])
        expect(pg.formErrors?.(filled(), { keepCredentials: false })).toEqual([])
    })

    test('a stored config round-trips through the form', () => {
        for (const cfg of [
            { backend: 'pyarrow', tables: ['orders', 'customers'] },
            { backend: 'sqlalchemy' },
            // Saved before backends existed: stays without one.
            { tables: ['orders'] },
            {},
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
