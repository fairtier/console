import { describe, expect, test } from 'bun:test'
import { authorizeUrl } from './pkce'

const config = {
    authUrl: 'https://auth.example.com',
    clientId: 'console-id',
    redirectUri: 'https://console.example.com/callback',
}
const req = { state: 's1', codeChallenge: 'c1' }

describe('authorizeUrl', () => {
    test('without a hint, it is the plain login page', () => {
        const url = new URL(authorizeUrl(config, req))
        expect(url.origin + url.pathname).toBe('https://auth.example.com/login/oauth/authorize')
        expect(url.searchParams.get('client_id')).toBe('console-id')
        expect(url.searchParams.get('redirect_uri')).toBe('https://console.example.com/callback')
        expect(url.searchParams.get('state')).toBe('s1')
        expect(url.searchParams.get('code_challenge')).toBe('c1')
        expect(url.searchParams.get('code_challenge_method')).toBe('S256')
        expect(url.searchParams.has('provider_hint')).toBe(false)
    })

    test('with a hint, Casdoor is asked to go straight to that provider', () => {
        const url = new URL(authorizeUrl(config, { ...req, providerHint: 'fairtier-central' }))
        expect(url.searchParams.get('provider_hint')).toBe('fairtier-central')
    })

    test('an empty hint sends none', () => {
        const url = new URL(authorizeUrl(config, { ...req, providerHint: '' }))
        expect(url.searchParams.has('provider_hint')).toBe(false)
    })

    test('the signup variant keeps its path', () => {
        const url = new URL(authorizeUrl(config, { ...req, path: 'signup' }))
        expect(url.pathname).toBe('/signup/oauth/authorize')
    })
})
