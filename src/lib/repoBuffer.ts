// An open file in the repo editor (BoxRepoEditor) and what a save does to it.

export interface RepoBuffer {
    path: string
    content: string
    /** The blob sha the next save is guarded by; '' = a new file. */
    sha: string
    dirty: boolean
}

/**
 * Records a finished save of `sent` (the content that went out) as blob
 * `sha`. The buffer may have been edited while the save was in flight: it
 * stays dirty unless it still holds exactly what was saved, so those edits are
 * not shown as saved. The sha moves either way, because the repo now holds
 * the saved blob and the next save must be guarded by it, not the old one.
 */
export function markSaved(buf: RepoBuffer, sent: string, sha: string): void {
    buf.sha = sha
    buf.dirty = buf.content !== sent
}
