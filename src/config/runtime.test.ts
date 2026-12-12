import { describe, expect, test } from 'bun:test'
import { merge, type RuntimeConfig } from './runtime'

const base: RuntimeConfig = {
    workspaceApiUrl: 'https://api.example.com',
    authUrl: 'https://auth.example.com',
    authClientId: 'console-id',
    authRedirectUri: 'https://console.example.com/callback',
    authOrganization: 'acme',
    accountUrl: null,
    sentryDsn: '',
    authProviderHint: '',
}

describe('authProviderHint', () => {
    test('absent or null leaves one sign-in button', () => {
        expect(merge(base, {}).authProviderHint).toBe('')
        expect(merge(base, { authProviderHint: null }).authProviderHint).toBe('')
    })

    test('a deployment that sets it gets the provider button', () => {
        expect(merge(base, { authProviderHint: 'fairtier-central' }).authProviderHint).toBe('fairtier-central')
    })

    test('empty or blank turns it off over a build-time value', () => {
        const dev = { ...base, authProviderHint: 'fairtier-central' }
        expect(merge(dev, { authProviderHint: '' }).authProviderHint).toBe('')
        expect(merge(dev, { authProviderHint: '  ' }).authProviderHint).toBe('')
    })
})
