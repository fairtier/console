// Links from a commit to its page in the workspace's own Gitea.
//
// The address comes from the bootstrap document (workspace-api 0.90.0+:
// `gitea_web_url` and `gitea_owner`), never from a pattern built here: a
// self-hosted workspace may serve Gitea anywhere. Without both, or with a
// value that is not a plain http(s) address, there is no link and the Console
// shows the sha with a copy button, as it did before the fields existed.

/** Where the workspace's repositories are browsed, or null when it does not say. */
export interface GitWeb {
    base: string
    owner: string
}

/** The address pair from the bootstrap document, or null for none / nonsense. */
export function gitWebFrom(base: string | undefined, owner: string | undefined): GitWeb | null {
    const b = (base ?? '').trim()
    const o = (owner ?? '').trim()
    if (!b || !o) return null
    let url: URL
    try {
        url = new URL(b)
    } catch {
        return null
    }
    // Only a web page: a javascript: or data: address would run in the Console.
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    // The commit path goes after the base, never into its query or fragment.
    url.search = ''
    url.hash = ''
    return { base: url.toString().replace(/\/+$/, ''), owner: o }
}

const SHA = /^[0-9a-f]{7,64}$/i

/**
 * The page of one commit, `<base>/<owner>/<repo>/commit/<sha>`, or '' when
 * there is nothing to link: no address, no repository, or not a sha.
 */
export function commitUrl(web: GitWeb | null, repo: string, sha: string): string {
    if (!web || !repo || !SHA.test(sha)) return ''
    return `${web.base}/${encodeURIComponent(web.owner)}/${encodeURIComponent(repo)}/commit/${sha}`
}

interface EventFiles {
    detail?: { files: { repo: string; commit: string }[]; truncated?: boolean }
    resource?: { kind: string; name: string }
}

/**
 * The repository an audit event's commit is in. A change made through the
 * API lists each commit beside the file it wrote; a git event lists the
 * commits made to its one file. A repository file's resource names its
 * repository too ("<repo>:<path>"). Anything else: unknown, so no link.
 */
export function commitRepo(ev: EventFiles, sha: string): string {
    const files = ev.detail?.files ?? []
    const own = files.find((f) => f.commit === sha)
    if (own?.repo) return own.repo
    // A detail cut to size may have lost the commit's own file: no guessing.
    if (ev.detail?.truncated) return ''
    const repos = new Set(files.map((f) => f.repo).filter(Boolean))
    if (repos.size === 1) return [...repos][0] ?? ''
    if (repos.size === 0 && ev.resource?.kind === 'repo_file') {
        const colon = ev.resource.name.indexOf(':')
        if (colon > 0) return ev.resource.name.slice(0, colon)
    }
    return ''
}
