// RP-initiated logout at the workspace's Casdoor.
//
// Sent as a form POST, not a URL: the hint is a token, and in a query string
// it would land in the browser's history and the access logs of every proxy
// on the way. Casdoor takes /api/logout as GET or POST (3.153.0 and 4.29.0).

export interface LogoutRequest {
    action: string
    fields: Record<string, string>
}

/**
 * What to send to end the Casdoor session and come back to `returnTo`.
 *
 * `idToken` is the `id_token` of the token response. On Casdoor 4.x that is
 * a token of its own; on 3.x it is the access token again, and Casdoor finds
 * the session by either. Without any hint, Casdoor ends the session from its
 * cookie and checks `returnTo` against the application that session was
 * last used with, which can be another one (Rill, Gitea) and refuse it; so
 * a session from before the ID token was kept falls back to the access token.
 */
export function logoutRequest(
    authUrl: string,
    clientId: string,
    returnTo: string,
    idToken: string | null,
    accessToken: string | null,
): LogoutRequest {
    const fields: Record<string, string> = {
        client_id: clientId,
        post_logout_redirect_uri: returnTo,
    }
    const hint = idToken || accessToken
    if (hint) fields.id_token_hint = hint
    return { action: `${authUrl}/api/logout`, fields }
}

/**
 * Navigates the browser with the request as a form POST.
 *
 * Under a `no-referrer` policy the POST carries `Origin: null`. A top-level
 * navigation needs no CORS, but Casdoor's CORS filter refuses (403) any
 * request whose Origin is not on its allow-list, and the Console's origin is
 * not on it: the list is built from applications' redirect URIs read as
 * URLs, and the Console's are regular expressions. Casdoor reads "null" as
 * no origin. The policy is set on the document, the page being left anyway,
 * because browsers do not apply a form's `rel="noreferrer"` to its Origin.
 */
export function submitLogout(req: LogoutRequest): void {
    const policy = document.createElement('meta')
    policy.name = 'referrer'
    policy.content = 'no-referrer'
    document.head.appendChild(policy)

    const form = document.createElement('form')
    form.method = 'POST'
    form.action = req.action
    form.style.display = 'none'
    for (const [name, value] of Object.entries(req.fields)) {
        const input = document.createElement('input')
        input.type = 'hidden'
        input.name = name
        input.value = value
        form.appendChild(input)
    }
    document.body.appendChild(form)
    form.submit()
}
