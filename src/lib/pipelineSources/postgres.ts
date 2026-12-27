// `sql_database`: dlt's SQL source, which on a FairTier box reads PostgreSQL
// only (the worker image installs psycopg and no other driver, and the save
// refuses any other dialect).
//
// The guided form is a host, a port, a database, a user, a password and an
// sslmode, plus the tables and the backend. Since workspace-api 0.80.0 (and
// dlt-worker 0.37.0) the connection is in the definition: host, port,
// database, username and sslmode are `source_config` keys, plaintext in the
// pipeline file like any other setting, and the credentials are
// `{"password": …}` and nothing else. The same trade-off as the duckdb
// databases (duckDbDatabase.ts), so an existing pipeline opens with its
// connection filled in and only the password blank ("unchanged").
//
// The server binds the stored password to those five fields
// (workspace-api credential_destination.go, sqlDatabaseDestination): a change
// to any of them needs the password again, compared as saved — an absent port
// is 0, so writing `port: 5432` where there was none is a change. The form
// asks for the password by exactly that rule (passwordRequired).
//
// The older shape, no connection key in the config and the whole URL as a
// `connection_string` credential, still works and is not rewritten behind the
// user's back: such a pipeline opens as "uses a stored connection string",
// with its tables and backend editable, and converting it to fields means
// entering all of them, password included (the binding moves, so the server
// asks for it too). The form never writes a connection_string.

import type { FormContext, PipelineForm, PipelineSource, SqlConnection } from './types'

/** The connection keys of a sql_database config (workspace-api sqlDatabaseConnection). */
const CONNECTION_KEYS = ['host', 'port', 'database', 'username', 'sslmode'] as const

/** Keys of a sql_database config the guided form can represent. */
const GUIDED_KEYS = new Set<string>(['tables', 'backend', ...CONNECTION_KEYS])

/** The backends the worker reads rows with (workspace-api pipeline_schema.go). */
export const SQL_BACKENDS = ['pyarrow', 'sqlalchemy'] as const

/**
 * libpq's sslmode values. '' leaves the key out, which is the driver's own
 * default (prefer) — not a value we would pick on the user's behalf.
 */
export const PG_SSL_MODES = ['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'] as const

export const POSTGRES_DEFAULT_PORT = '5432'

/**
 * One host name, IPv4 or IPv6 address: no host list, port, path or socket
 * directory. workspace-api's sqlDatabaseHostPattern, verbatim.
 */
const HOST_RE =
    /^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(\.([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*$|^[0-9A-Fa-f:]*:[0-9A-Fa-f:.]*$/

/** No control characters in database or username (sqlDatabaseNamePattern). */
const NAME_RE = /^[^\x00-\x1f\x7f]+$/

/** A port is blank (absent: 5432) or a whole number from 1 to 65535. */
function portValid(port: string): boolean {
    const p = port.trim()
    return p === '' || (/^\d{1,5}$/.test(p) && Number(p) >= 1 && Number(p) <= 65535)
}

/**
 * connectionOf is the connection the form would save, in the shape the server
 * binds the password to: trimmed as toConfig writes it, an absent port 0, an
 * absent database or sslmode ''.
 */
export function connectionOf(form: PipelineForm): SqlConnection {
    const port = form.dbPort.trim()
    return {
        host: form.dbHost.trim(),
        port: portValid(port) && port !== '' ? Number(port) : 0,
        database: form.dbDatabase.trim(),
        username: form.dbUser.trim(),
        sslmode: form.dbSslMode,
    }
}

function sameConnection(a: SqlConnection, b: SqlConnection): boolean {
    return CONNECTION_KEYS.every((k) => a[k] === b[k])
}

/**
 * keepsConnectionString: an edit of a pipeline whose stored credential is a
 * whole connection_string, left as it is. The form then shows that state
 * instead of the fields, and sends no connection and no credentials.
 */
export function keepsConnectionString(form: PipelineForm, ctx?: FormContext): boolean {
    return !!ctx?.keepCredentials && form.sqlStoredConnection === null && !form.sqlConvert
}

/**
 * passwordRequired: whether a save needs the password typed — always, except
 * on an edit that keeps a stored password whose connection is unchanged
 * (the server's binding rule, field for field).
 */
export function passwordRequired(form: PipelineForm, ctx?: FormContext): boolean {
    if (!ctx?.keepCredentials) return true
    if (keepsConnectionString(form, ctx)) return false
    const stored = form.sqlStoredConnection
    return stored === null || !sameConnection(connectionOf(form), stored)
}

/** The stored connection of a config, or null when it names none (a connection_string credential). */
function storedConnection(parsed: Record<string, unknown>): SqlConnection | null {
    // The server's split(): a non-empty string, or a port that is not null.
    const named = CONNECTION_KEYS.some((k) =>
        k === 'port' ? parsed.port !== undefined && parsed.port !== null : typeof parsed[k] === 'string' && parsed[k] !== '',
    )
    if (!named) return null
    return {
        host: typeof parsed.host === 'string' ? parsed.host : '',
        port: typeof parsed.port === 'number' ? parsed.port : 0,
        database: typeof parsed.database === 'string' ? parsed.database : '',
        username: typeof parsed.username === 'string' ? parsed.username : '',
        sslmode: typeof parsed.sslmode === 'string' ? parsed.sslmode : '',
    }
}

/**
 * Connection keys the form can hold unchanged: absent, or the values a save
 * would write back as they are. A value the form would trim, or one the
 * server refuses, opens the JSON editor instead.
 */
function connectionGuidable(parsed: Record<string, unknown>): boolean {
    const { host, port, database, username, sslmode } = parsed
    if (CONNECTION_KEYS.every((k) => parsed[k] === undefined)) return true
    if (typeof host !== 'string' || !HOST_RE.test(host) || host === '') return false
    if (typeof username !== 'string' || !NAME_RE.test(username) || username !== username.trim()) return false
    if (database !== undefined && (typeof database !== 'string' || !NAME_RE.test(database) || database !== database.trim())) return false
    if (port !== undefined && !(typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535)) return false
    if (sslmode !== undefined && !(PG_SSL_MODES as readonly unknown[]).includes(sslmode)) return false
    return true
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
    // The password is one field, but whether it is needed depends on the
    // connection beside it, so the CredentialsCard renders the connection
    // form (CREDENTIAL_FORMS) and packCredentials sends it.
    credentialFields: [],
    credentialFormFields: [{ field: 'dbPassword', labelKey: 'pipelinesUi.wizard.configure.duckdb.password', path: 'password' }],
    schedulable: true,
    fileDrop: false,
    googleScope: () => '',

    // Shapes mirror workspace-api's validators (workspace/pipeline_schema.go).
    // backend: how the worker reads rows. A new pipeline gets "pyarrow" on the
    // server anyway (workspace-api 0.48.0); showing it keeps the example equal
    // to what is saved.
    configPlaceholder:
        '{\n  "host": "db.example.com",\n  "port": 5432,\n  "database": "shop",\n  "username": "readonly",\n  "backend": "pyarrow",\n  "tables": ["orders", "customers"]\n}',
    credentialsPlaceholder: '{"password": "…"}',
    // A pipeline that keeps a stored connection_string, under a config that
    // still names no connection, is the older shape: its credential is the
    // whole URL. Anything else (a new pipeline included) is the password.
    credentialsPlaceholderFor(config, form, ctx) {
        const legacy = !!ctx?.keepCredentials && form.sqlStoredConnection === null
        if (legacy && (config === null || storedConnection(config) === null)) {
            return '{"connection_string": "postgresql://user:…@db.example.com:5432/shop"}'
        }
        return '{"password": "…"}'
    },
    credentialsHidden: (form, ctx) => keepsConnectionString(form, ctx),

    isGuidable(parsed) {
        if (!Object.keys(parsed).every((k) => GUIDED_KEYS.has(k))) return false
        if (parseTableNames(parsed.tables) === null) return false
        if (!connectionGuidable(parsed)) return false
        const b = parsed.backend
        return b === undefined || b === null || (SQL_BACKENDS as readonly unknown[]).includes(b)
    },

    toForm(parsed): Partial<PipelineForm> {
        const b = parsed.backend
        const stored = storedConnection(parsed)
        return {
            dbHost: stored?.host ?? '',
            // Absent stays blank (5432 by default), so saving does not write
            // a port nobody chose — which would also be a binding change.
            dbPort: stored?.port ? String(stored.port) : '',
            dbDatabase: stored?.database ?? '',
            dbUser: stored?.username ?? '',
            // Write-only: the credential.
            dbPassword: '',
            dbSslMode: stored?.sslmode ?? '',
            // A config with a connection is never a kept connection_string:
            // coming back from the JSON editor with a host added, the form is
            // converting (decided here once, not per keystroke). A load
            // resets it right after, from storedFields.
            sqlConvert: stored !== null,
            sqlTables: [...(parseTableNames(parsed.tables) ?? [])],
            sqlBackend: typeof b === 'string' && (SQL_BACKENDS as readonly string[]).includes(b) ? b : '',
        }
    },

    // The connection the stored password is bound to, and no conversion
    // under way: set when a pipeline is loaded (unpackSourceConfig's
    // `stored`), not when the JSON editor hands a config back to the form.
    storedFields(parsed) {
        return { sqlStoredConnection: storedConnection(parsed), sqlConvert: false }
    },

    toConfig(form) {
        const cfg: Record<string, unknown> = {}
        // No host: no connection key at all — a kept connection_string, or a
        // form not filled in yet (formErrors says so before any save).
        const c = connectionOf(form)
        if (c.host) {
            cfg.host = c.host
            if (c.port) cfg.port = c.port
            if (c.database) cfg.database = c.database
            if (c.username) cfg.username = c.username
            if (c.sslmode) cfg.sslmode = c.sslmode
        }
        if (form.sqlBackend) cfg.backend = form.sqlBackend
        const tables = form.sqlTables.map((t) => t.trim()).filter(Boolean)
        // No tables = every table, which is the key's absence: `[]` is not
        // written, so its meaning never depends on the worker's reading of it.
        if (tables.length) cfg.tables = tables
        return cfg
    },

    // The password alone, taken as typed (a space at its end is part of it).
    // Null — keep what is stored — when none was typed.
    packCredentials(form) {
        return form.dbPassword !== '' ? { password: form.dbPassword } : null
    },

    formErrors(form, ctx?: FormContext) {
        if (keepsConnectionString(form, ctx)) return []
        const errors: string[] = []
        const host = form.dbHost.trim()
        if (!host) errors.push('pipelines.validation.hostRequired')
        else if (!HOST_RE.test(host)) errors.push('pipelines.validation.hostInvalid')
        if (!portValid(form.dbPort)) errors.push('pipelines.validation.portInvalid')
        if (!form.dbUser.trim()) errors.push('pipelines.validation.userRequired')
        if (!form.dbPassword && passwordRequired(form, ctx)) errors.push('pipelines.validation.passwordRequired')
        return errors
    },

    // Selecting the type: the default port, every table until some are named,
    // and the backend a new pipeline gets anyway, shown rather than implied.
    defaults: {
        dbPort: POSTGRES_DEFAULT_PORT,
        dbSslMode: '',
        sqlStoredConnection: null,
        sqlConvert: false,
        sqlTables: [],
        sqlBackend: 'pyarrow',
    },
}
