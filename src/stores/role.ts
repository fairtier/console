import { defineStore } from 'pinia'
import { ref } from 'vue'
import { Code, ConnectError } from '@connectrpc/connect'
import { accessTokenClient } from '../api'
import { useUserStore } from './user'
import { useWorkspaceStore } from './workspace'

/**
 * Whether the signed-in person administers the workspace.
 *
 * - `admin`: the workspace said so.
 * - `member`: the workspace said they do not.
 * - `unknown`: nothing said either way. The only signal workspace-api gives is
 *   `ListAccessTokens.can_administer`, and that service is served only while
 *   the workspace runs MCP (`MCP_ENABLED=true`); off, or on an error, the
 *   Console cannot tell.
 *
 * This only decides what the Console OFFERS. Every administrator-only call is
 * refused by workspace-api itself for anyone else, so `unknown` keeps an
 * action on offer rather than locking an administrator out of it: the server
 * then answers a member with PERMISSION_DENIED, which the view shows.
 */
export type WorkspaceRole = 'admin' | 'member' | 'unknown'

export const useRoleStore = defineStore('role', () => {
    const role = ref<WorkspaceRole>('unknown')
    // Whose role `role` is: a sign-out and someone else's sign-in in the same
    // tab must not inherit the previous person's answer.
    let roleOf: string | null = null
    // Set once the answer cannot change for this person: `admin`, or a box
    // that does not serve the token API. A `member` answer is never settled:
    // workspace-api also answers can_administer false while the member
    // directory is unreachable, so it is asked again by the next view.
    let loadedFor: string | null = null
    let inFlight: Promise<void> | null = null

    /** Reads the role once per signed-in person; safe to call from any view. */
    function ensureLoaded(): Promise<void> {
        const who = useUserStore().userId
        if (who && who === loadedFor) return Promise.resolve()
        if (!inFlight) {
            inFlight = load(who).finally(() => {
                inFlight = null
            })
        }
        return inFlight
    }

    async function load(who: string | null): Promise<void> {
        if (roleOf !== who) role.value = 'unknown'
        roleOf = who
        const workspace = useWorkspaceStore()
        await workspace.ensureLoaded()
        // Not served: nothing to ask. Undefined (an older box) is probed.
        if (workspace.mcpEnabled === false) {
            loadedFor = who
            return
        }
        try {
            const resp = await accessTokenClient.listAccessTokens({})
            role.value = resp.canAdminister ? 'admin' : 'member'
            if (resp.canAdminister) loadedFor = who
        } catch (err) {
            // Unimplemented/NotFound: an older box without MCP, which will not
            // start answering; settled. Anything else is asked again by the
            // next view that needs it.
            if (err instanceof ConnectError && (err.code === Code.Unimplemented || err.code === Code.NotFound)) {
                loadedFor = who
            }
            role.value = 'unknown'
        }
    }

    return { role, ensureLoaded }
})
