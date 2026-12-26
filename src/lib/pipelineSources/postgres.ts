// `sql_database`: dlt's SQL source, which on a FairTier box reads PostgreSQL
// only (the worker image installs psycopg and no other driver, and the save
// refuses any other dialect).
//
// The guided form is a host, a port, a database, a user, a password and an
// sslmode, plus the tables and the backend. Where they land is not a choice:
// the config's schema (workspace-api `source_config.sql_database`) has keys for
// the tables, the backend and the chunk size and nothing else, and the worker
// reads the connection from one credential, `connection_string`. So the whole
// connection is assembled here into that URL and stored encrypted, and the
// config carries what is left.
//
// The consequence is the opposite trade-off from the duckdb databases
// (duckDbDatabase.ts), where only the password is a credential: credentials
// are write-only, so an existing pipeline opens with the connection fields
// blank ("leave empty to keep"), and changing any part of the connection means
// entering all of it again. Its tables and backend round-trip like any config.

import type { FormContext, PipelineForm, PipelineSource } from './types'

/** Keys of a sql_database config the guided form can represent. */
const GUIDED_KEYS = new Set(['tables', 'backend'])

/** The backends the worker reads rows with (workspace-api pipeline_schema.go). */
export const SQL_BACKENDS = ['pyarrow', 'sqlalchemy'] as const

/**
 * libpq's sslmode values. '' leaves the parameter out, which is libpq's own
 * default (prefer) — not a value we would pick on the user's behalf.
 */
export const PG_SSL_MODES = ['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'] as const

export const POSTGRES_DEFAULT_PORT = '5432'

/** The parts a PostgreSQL connection string is built from. */
export interface PgConnection {
    host: string
    port: string
    database: string
    user: string
    password: string
    sslmode: string
}

/**
 * pgConnectionString renders the SQLAlchemy URL the worker connects with:
 * `postgresql://user:password@host:port/database?sslmode=…`.
 *
 * User, password and database are percent-encoded (SQLAlchemy decodes all
 * three), so an `@`, `:` or `/` in a password stays a password. An IPv6 host
 * is bracketed. The password is taken as typed — a space at its end is part
 * of it.
 */
export function pgConnectionString(c: PgConnection): string {
    const host = c.host.trim()
    const hostPart = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
    const port = c.port.trim()
    let auth = encodeURIComponent(c.user.trim())
    if (c.password !== '') auth += `:${encodeURIComponent(c.password)}`
    let url = `postgresql://${auth}@${hostPart}${port ? `:${port}` : ''}/${encodeURIComponent(c.database.trim())}`
    if (c.sslmode) url += `?sslmode=${encodeURIComponent(c.sslmode)}`
    return url
}

/**
 * connectionTyped: whether the user entered any part of the connection. The
 * default port does not count — selecting the type prefills it — but any
 * other does: on an edit, typing only a new port must not be ignored.
 */
export function connectionTyped(form: PipelineForm): boolean {
    const port = form.dbPort.trim()
    return !!(
        form.dbHost.trim() ||
        form.dbDatabase.trim() ||
        form.dbUser.trim() ||
        form.dbPassword ||
        form.dbSslMode ||
        (port && port !== POSTGRES_DEFAULT_PORT)
    )
}

/** A port is blank (libpq's 5432) or a whole number from 1 to 65535. */
function portValid(port: string): boolean {
    const p = port.trim()
    return p === '' || (/^\d{1,5}$/.test(p) && Number(p) >= 1 && Number(p) <= 65535)
}

/**
 * A host is a name or an address alone. A pasted "db:5433" or a whole URL
 * would be bracketed or misread as the host; one colon is a port, two or more
 * an IPv6 address.
 */
function hostValid(host: string): boolean {
    const h = host.trim()
    if (/[\s/@?#]/.test(h)) return false
    const colons = (h.match(/:/g) ?? []).length
    return colons === 0 || colons >= 2
}

function connectionOf(form: PipelineForm): PgConnection {
    return {
        host: form.dbHost,
        port: form.dbPort,
        database: form.dbDatabase,
        user: form.dbUser,
        password: form.dbPassword,
        sslmode: form.dbSslMode,
    }
}

/** A table list the form can hold: absent, or names. Never `[]`, whose meaning the form cannot show. */
function parseTableNames(value: unknown): string[] | null {
    if (value === undefined || value === null) return []
    if (!Array.isArray(value) || value.length === 0) return null
    // A name the form would trim on save is not one it can hold unchanged.
    if (!value.every((t) => typeof t === 'string' && t !== '' && t === t.trim())) return null
    return value as string[]
}

export const postgres: PipelineSource = {
    key: 'sql_database',
    id: 'sql_database',
    group: 'databases',
    labelKey: 'pipelines.sourceTypes.sql_database',
    badge: { abbr: 'SQL', bg: 'var(--info-soft)', fg: 'var(--info-ink)' },

    guided: true,
    credentials: true,
    // The connection is one composed credential (packCredentials), not
    // fields packed by path; the CredentialsCard renders its own form.
    credentialFields: [],
    schedulable: true,
    fileDrop: false,
    googleScope: () => '',

    // Shapes mirror workspace-api's validators (workspace/pipeline_schema.go).
    // backend: how the worker reads rows. A new pipeline gets "pyarrow" on the
    // server anyway (workspace-api 0.48.0); showing it keeps the example equal
    // to what is saved.
    configPlaceholder: '{\n  "backend": "pyarrow",\n  "tables": ["orders", "customers"]\n}',
    credentialsPlaceholder: '{"connection_string": "postgresql://user:password@host:5432/shop"}',

    isGuidable(parsed) {
        if (!Object.keys(parsed).every((k) => GUIDED_KEYS.has(k))) return false
        if (parseTableNames(parsed.tables) === null) return false
        const b = parsed.backend
        return b === undefined || b === null || (SQL_BACKENDS as readonly unknown[]).includes(b)
    },

    toForm(parsed): Partial<PipelineForm> {
        const b = parsed.backend
        return {
            // Write-only, every one of them: the connection is the credential.
            dbHost: '',
            dbPort: '',
            dbDatabase: '',
            dbUser: '',
            dbPassword: '',
            dbSslMode: '',
            sqlTables: [...(parseTableNames(parsed.tables) ?? [])],
            sqlBackend: typeof b === 'string' && (SQL_BACKENDS as readonly string[]).includes(b) ? b : '',
        }
    },

    toConfig(form) {
        const cfg: Record<string, unknown> = {}
        if (form.sqlBackend) cfg.backend = form.sqlBackend
        const tables = form.sqlTables.map((t) => t.trim()).filter(Boolean)
        // No tables = every table, which is the key's absence: `[]` is not
        // written, so its meaning never depends on the worker's reading of it.
        if (tables.length) cfg.tables = tables
        return cfg
    },

    packCredentials(form) {
        if (!connectionTyped(form)) return null
        return { connection_string: pgConnectionString(connectionOf(form)) }
    },

    formErrors(form, ctx?: FormContext) {
        // Nothing typed on an edit keeps the stored connection. Anything typed
        // replaces all of it, so then all of it is needed.
        if (ctx?.keepCredentials && !connectionTyped(form)) return []
        const errors: string[] = []
        if (!form.dbHost.trim()) errors.push('pipelines.validation.hostRequired')
        else if (!hostValid(form.dbHost)) errors.push('pipelines.validation.hostInvalid')
        if (!portValid(form.dbPort)) errors.push('pipelines.validation.portInvalid')
        if (!form.dbDatabase.trim()) errors.push('pipelines.validation.databaseRequired')
        if (!form.dbUser.trim()) errors.push('pipelines.validation.userRequired')
        if (!form.dbPassword) errors.push('pipelines.validation.passwordRequired')
        return errors
    },

    // Selecting the type: the default port, every table until some are named,
    // and the backend a new pipeline gets anyway, shown rather than implied.
    defaults: { dbPort: POSTGRES_DEFAULT_PORT, dbSslMode: '', sqlTables: [], sqlBackend: 'pyarrow' },
}
