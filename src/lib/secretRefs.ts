// `{"$secret": "<name>"}` references in a source config.
//
// A rest_api config never holds a credential: wherever dlt takes a secret
// string (a bearer token, an API key, a password, an Authorization header) the
// config holds a reference object instead, and the value travels separately,
// encrypted, as credentials `{"secrets": {"<name>": "<value>"}}`. The worker
// swaps each reference for its value just before the run.
//
// This module only finds and builds references. Whether a reference is
// *allowed* at a given spot is the server's call (the schema in dlt-worker,
// vendored into workspace-api); the Console asks for a value per name it
// finds and lets the save name anything wrong.

/** The one key a reference object has. */
export const SECRET_KEY = '$secret'

/** What the server accepts as a name; used to label, never to filter. */
export const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

/** A `{"$secret": "<name>"}` object. */
export interface SecretRef {
    [SECRET_KEY]: string
}

/** secretRef builds the reference for a name. */
export function secretRef(name: string): SecretRef {
    return { [SECRET_KEY]: name }
}

/**
 * secretRefName returns the name when `v` is a reference — an object with
 * exactly the one `$secret` key holding a non-empty string — and null
 * otherwise.
 */
export function secretRefName(v: unknown): string | null {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null
    const keys = Object.keys(v)
    if (keys.length !== 1 || keys[0] !== SECRET_KEY) return null
    const name = (v as Record<string, unknown>)[SECRET_KEY]
    return typeof name === 'string' && name !== '' ? name : null
}

/**
 * collectSecretRefs walks any JSON value and returns every reference name in
 * it, once each, in the order first met.
 *
 * Deep on purpose: a reference may sit in client.auth, in a resource's
 * endpoint.params or headers, in resource_defaults — anywhere dlt takes a
 * string. Missing one would mean a run that fails on a secret nobody was
 * asked for.
 */
export function collectSecretRefs(value: unknown): string[] {
    const seen = new Set<string>()
    const walk = (v: unknown): void => {
        const name = secretRefName(v)
        if (name !== null) {
            seen.add(name)
            return
        }
        if (Array.isArray(v)) {
            for (const item of v) walk(item)
        } else if (v && typeof v === 'object') {
            for (const item of Object.values(v)) walk(item)
        }
    }
    walk(value)
    return [...seen]
}

/**
 * secretsPayload is the credentials a save sends: `{"secrets": {...}}` with
 * only the referenced names the user typed a value for, or null when they
 * typed none — which on update means "keep everything stored".
 *
 * Never carries anything else: `origins` is the server's to write, and a value
 * for a name the config no longer references is dropped here rather than
 * stored next to nothing.
 */
export function secretsPayload(
    names: string[],
    values: Record<string, string>,
): { secrets: Record<string, string> } | null {
    const secrets: Record<string, string> = {}
    for (const name of names) {
        // Own properties only: a secret named "constructor" is not typed
        // just because every object has one.
        const v = Object.prototype.hasOwnProperty.call(values, name) ? values[name] : undefined
        if (typeof v === 'string' && v !== '') Object.defineProperty(secrets, name, { value: v, enumerable: true, writable: true, configurable: true })
    }
    return Object.keys(secrets).length ? { secrets } : null
}
