import { defineStore } from 'pinia'
import { ref } from 'vue'
import { Code, ConnectError } from '@connectrpc/connect'
import { accessTokenClient, memberClient } from '../api'
import { Role } from '../api/gen/member_pb.js'
import { useUserStore } from './user'
import { useWorkspaceStore } from './workspace'

/**
 * Whether the signed-in person administers the workspace.
 *
 * - `admin`: the workspace said so.
 * - `member`: the workspace said they do not (also a person its directory no
 *   longer lists).
 * - `unknown`: nothing said either way: the workspace could not ask its
 *   member directory, or an older API has no way to say.
 *
 * Asked of `MemberService.WhoAmI` (workspace-api 0.74+, served whether or not
 * the workspace runs MCP), which answers from the same lookup every
 * administrator-only call makes, so what the Console offers is what the
 * server allows. An older API answers Unimplemented; then the only signal is
 * `ListAccessTokens.can_administer`, served only with `MCP_ENABLED=true`.
 *
 * This only decides what the Console OFFERS. Every administrator-only call is
 * refused by workspace-api itself for anyone else, so `unknown` keeps an
 * action on offer rather than locking an administrator out of it: the server
 * then answers a member with PERMISSION_DENIED, which the view shows.
 */
export type WorkspaceRole = 'admin' | 'member' | 'unknown'

function isUnserved(err: unknown): boolean {
    return err instanceof ConnectError && (err.code === Code.Unimplemented || err.code === Code.NotFound)
}

export const useRoleStore = defineStore('role', () => {
    const role = ref<WorkspaceRole>('unknown')
    // Whose role `role` is: a sign-out and someone else's sign-in in the same
    // tab must not inherit the previous person's answer.
    let roleOf: string | null = null
    // Set once the answer is settled for this person: a definite WhoAmI
    // answer, a legacy `admin`, or a box that serves neither signal. An
    // `unknown` (a directory outage, an error) is asked again by the next
    // view; so is a legacy `member`, since can_administer also answers false
    // while the member directory is unreachable.
    let loadedFor: string | null = null
    let inFlight: Promise<void> | null = null
    let inFlightFor: string | null = null
    // False once the API answered WhoAmI Unimplemented: an older
    // workspace-api (its mux answers a bare 404, which Connect reads as
    // Unimplemented), which does not start serving it without a reload.
    // NotFound is not that: WhoAmI answers it for a caller of no workspace.
    let whoAmIServed = true

    /** Reads the role once per signed-in person; safe to call from any view. */
    function ensureLoaded(): Promise<void> {
        const who = useUserStore().userId
        if (who && who === loadedFor) return Promise.resolve()
        if (!inFlight || inFlightFor !== who) {
            const p = load(who).finally(() => {
                if (inFlight === p) inFlight = null
            })
            inFlight = p
            inFlightFor = who
        }
        return inFlight
    }

    async function load(who: string | null): Promise<void> {
        if (roleOf !== who) role.value = 'unknown'
        roleOf = who
        if (whoAmIServed) {
            try {
                const resp = await memberClient.whoAmI({})
                // Someone else signed in meanwhile: theirs is asked anew.
                if (roleOf !== who) return
                switch (resp.role) {
                    case Role.ADMIN:
                        role.value = 'admin'
                        loadedFor = who
                        return
                    case Role.MEMBER:
                    case Role.NONE:
                        role.value = 'member'
                        loadedFor = who
                        return
                    default:
                        // ROLE_UNKNOWN (with its reason), or a value newer
                        // than these stubs: asked again by the next view.
                        role.value = 'unknown'
                        return
                }
            } catch (err) {
                if (roleOf !== who) return
                if (!(err instanceof ConnectError && err.code === Code.Unimplemented)) {
                    role.value = 'unknown'
                    return
                }
                whoAmIServed = false
            }
        }
        await loadLegacy(who)
    }

    // The pre-0.74 signal: ListAccessTokens.can_administer.
    async function loadLegacy(who: string | null): Promise<void> {
        const workspace = useWorkspaceStore()
        await workspace.ensureLoaded()
        // Not served: nothing to ask. Undefined (an older box) is probed.
        if (workspace.accessTokensEnabled === false) {
            loadedFor = who
            return
        }
        try {
            const resp = await accessTokenClient.listAccessTokens({})
            if (roleOf !== who) return
            role.value = resp.canAdminister ? 'admin' : 'member'
            if (resp.canAdminister) loadedFor = who
        } catch (err) {
            // Unimplemented/NotFound: an older box without MCP, which will not
            // start answering; settled. Anything else is asked again by the
            // next view that needs it.
            if (roleOf !== who) return
            if (isUnserved(err)) loadedFor = who
            role.value = 'unknown'
        }
    }

    return { role, ensureLoaded }
})
