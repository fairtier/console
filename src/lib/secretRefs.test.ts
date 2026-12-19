import { describe, expect, test } from 'bun:test'
import { collectSecretRefs, secretRef, secretRefName, secretsPayload } from './secretRefs'

describe('secretRefName', () => {
    test('recognises exactly a one-key $secret object', () => {
        expect(secretRefName({ $secret: 'api_key' })).toBe('api_key')
        expect(secretRefName(secretRef('token'))).toBe('token')
    })

    test('anything else is not a reference', () => {
        expect(secretRefName({ $secret: 'a', other: 1 })).toBeNull()
        expect(secretRefName({ $secret: '' })).toBeNull()
        expect(secretRefName({ $secret: 42 })).toBeNull()
        expect(secretRefName({ secret: 'a' })).toBeNull()
        expect(secretRefName('{api_key}')).toBeNull()
        expect(secretRefName([{ $secret: 'a' }])).toBeNull()
        expect(secretRefName(null)).toBeNull()
    })
})

describe('collectSecretRefs', () => {
    test('finds references at any depth, in auth, params and headers', () => {
        const cfg = {
            client: {
                base_url: 'https://api.example.com',
                auth: { type: 'bearer', token: { $secret: 'token' } },
                headers: { 'X-Tenant-Key': { $secret: 'tenant_key' } },
            },
            resource_defaults: { endpoint: { params: { api_token: { $secret: 'query_token' } } } },
            resources: [
                {
                    name: 'orders',
                    endpoint: {
                        path: 'orders',
                        params: { since: { type: 'incremental', cursor_path: 'updated_at' } },
                        headers: { Authorization: { $secret: 'orders_auth' } },
                    },
                },
                'customers',
            ],
        }
        expect(collectSecretRefs(cfg)).toEqual(['token', 'tenant_key', 'query_token', 'orders_auth'])
    })

    test('lists a name once however often it is referenced', () => {
        const cfg = {
            client: { auth: { type: 'api_key', api_key: { $secret: 'key' } } },
            resources: [
                { name: 'a', endpoint: { params: { key: { $secret: 'key' } } } },
                { name: 'b', endpoint: { headers: { 'X-Key': { $secret: 'key' } } } },
            ],
        }
        expect(collectSecretRefs(cfg)).toEqual(['key'])
    })

    test('finds references inside arrays', () => {
        expect(collectSecretRefs({ json: { tokens: [{ $secret: 'a' }, [{ $secret: 'b' }]] } })).toEqual(['a', 'b'])
    })

    test('a config without references has none', () => {
        expect(collectSecretRefs({ client: { base_url: 'https://x' }, resources: ['users'] })).toEqual([])
        expect(collectSecretRefs(null)).toEqual([])
        expect(collectSecretRefs('{token}')).toEqual([])
    })
})

describe('secretsPayload', () => {
    test('sends only the referenced names that were typed', () => {
        expect(secretsPayload(['token', 'other'], { token: 's3cr3t', other: '' })).toEqual({
            secrets: { token: 's3cr3t' },
        })
    })

    test('drops a value for a name the config no longer references', () => {
        expect(secretsPayload(['token'], { token: 't', old_key: 'k' })).toEqual({ secrets: { token: 't' } })
    })

    test('nothing typed is null — on update, keep what is stored', () => {
        expect(secretsPayload(['token'], {})).toBeNull()
        expect(secretsPayload([], { token: 't' })).toBeNull()
    })

    test('never carries origins or anything but secrets', () => {
        const out = secretsPayload(['origins', 'token'], { origins: 'x', token: 't' })
        expect(Object.keys(out ?? {})).toEqual(['secrets'])
    })
})
