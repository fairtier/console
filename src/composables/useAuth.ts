import { ref, computed } from 'vue'
import { useUserStore, type UserProfile } from '../stores/user'
import { runtimeConfig } from '../config/runtime'
import { beginAuthorize, exchangeCode, parseJwt, type OAuthConfig } from '../auth/pkce'
import { profileFromClaims } from '../auth/claims'
import { logoutRequest, submitLogout } from '../auth/logout'

// The workspace's own Casdoor. Read through runtimeConfig so a deployment
// points this at its issuer without a rebuild.
function oauthConfig(): OAuthConfig {
    const cfg = runtimeConfig()
    return {
        authUrl: cfg.authUrl,
        clientId: cfg.authClientId,
        redirectUri: cfg.authRedirectUri,
    }
}

export function useAuth() {
    const userStore = useUserStore()

    const isAuthenticated = computed(() => userStore.isAuthenticated)
    const isLoading = ref(false)
    const error = ref<string | null>(null)
    const user = computed(() => userStore.user)

    // Set when the deployment names a provider to offer as its own button
    // (FT_AUTH_PROVIDER_HINT); the login page then shows two. Config is
    // resolved before mount and never changes after, so a plain read.
    const providerHint = runtimeConfig().authProviderHint

    /**
     * Starts sign-in. `viaProvider` goes straight to the configured provider;
     * without it Casdoor shows its own page, with the password form.
     */
    async function login(viaProvider = false) {
        const hint = viaProvider ? providerHint : ''
        await beginAuthorize(oauthConfig(), 'workspace', 'login', hint || undefined)
    }

    async function handleCallback(code: string, state: string): Promise<boolean> {
        isLoading.value = true
        error.value = null

        try {
            const tokens = await exchangeCode(oauthConfig(), 'workspace', code, state)

            // Store tokens via user store
            userStore.setTokens(tokens.access_token, tokens.refresh_token)
            userStore.setIdToken(tokens.id_token ?? null)

            // The profile is whatever the token carried — there is no user
            // service to ask. Claim mapping: src/auth/claims.ts.
            const payload = parseJwt(tokens.access_token)
            if (payload) {
                const profile: UserProfile = {
                    ...profileFromClaims(payload),
                    organization: runtimeConfig().authOrganization,
                }
                userStore.setUser(profile)
            }

            return true
        } catch (e) {
            error.value = e instanceof Error ? e.message : 'Authentication failed'
            console.error('Auth callback error:', e)
            return false
        } finally {
            isLoading.value = false
        }
    }

    function logout() {
        const cfg = oauthConfig()
        const req = logoutRequest(cfg.authUrl, cfg.clientId, window.location.origin, userStore.idToken, userStore.accessToken)

        userStore.clearAuth()

        // End the Casdoor session too and come back here: auth/logout.ts.
        submitLogout(req)
    }

    function getAccessToken(): string | null {
        return userStore.accessToken
    }

    return {
        // State
        isAuthenticated,
        isLoading,
        error,
        user,
        providerHint,

        // Methods
        login,
        logout,
        handleCallback,
        getAccessToken,
    }
}
