import { describe, expect, test } from 'bun:test'
import { logoutRequest } from './logout'

describe('logoutRequest', () => {
    const auth = 'https://auth.example.test'
    const origin = 'https://console.example.test'

    test('posts to /api/logout with the ID token as the hint', () => {
        const r = logoutRequest(auth, 'cid', origin, 'id.tok.en', 'acc.ess.token')
        expect(r.action).toBe('https://auth.example.test/api/logout')
        expect(r.fields).toEqual({
            client_id: 'cid',
            post_logout_redirect_uri: origin,
            id_token_hint: 'id.tok.en',
        })
    })

    test('a session from before the ID token was kept falls back to the access token', () => {
        const r = logoutRequest(auth, 'cid', origin, null, 'acc.ess.token')
        expect(r.fields.id_token_hint).toBe('acc.ess.token')
    })

    test('no token at all sends no hint', () => {
        const r = logoutRequest(auth, 'cid', origin, null, null)
        expect(r.fields).toEqual({ client_id: 'cid', post_logout_redirect_uri: origin })
    })

    test('nothing goes into the URL', () => {
        const r = logoutRequest(auth, 'cid', origin, 'id.tok.en', null)
        expect(r.action).not.toContain('?')
    })
})
