// Where a pipeline, transformation or workflow and its definition file in the
// workspace's git repository disagree (workspace-api 0.57: refused_blob_sha,
// deletion_pending; 0.58: deletion_refused), and what still uses a pipeline
// or a transformation.
//
// The server refuses to delete something a workflow step or a transformation
// trigger still names, and holds a deletion from git for the same reason. It
// names the dependants itself (workspace-api 0.58: ListPipelineDependants /
// ListTransformationDependants, and an InUse detail on the refusal); the
// Console only words them.

/** The read fields that describe drift from the file, as the stubs carry them. */
export interface DriftLike {
    refusedBlobSha: string
    deletionPending: boolean
    /**
     * Why a pending deletion waits (workspace-api 0.58, pipelines and
     * transformations): true, for its dependants; false or absent, the
     * mass-deletion guard holds it.
     */
    deletionRefused?: boolean
}

export type DefinitionKind = 'pipeline' | 'transformation' | 'workflow'

/** A target that can be in use: a pipeline or a transformation, by id. */
export interface UseTarget {
    kind: 'pipeline' | 'transformation'
    id: string
}

/** One dependant as the stubs carry it (pipeline.v1.Dependant). */
export interface DependantLike {
    kind: string
    slug: string
    displayName: string
}

/** What still uses a target, by the name a user sees. Empty lists: nothing. */
export interface Dependants {
    workflows: string[]
    transformations: string[]
    /** Dependants of a kind this Console has no noun for, by name alone. */
    others?: string[]
}

export function hasDependants(d: Dependants): boolean {
    return d.workflows.length + d.transformations.length + (d.others?.length ?? 0) > 0
}

/**
 * dependantsFrom sorts the server's dependants into the lists the UI words,
 * by the name a user sees (display name, else slug), in the server's order
 * (sorted, each once). A kind this Console has no noun for yet goes to
 * `others` and is named without one, as the proto asks: it still blocks the
 * delete.
 */
export function dependantsFrom(deps: readonly DependantLike[]): Dependants {
    const shown = (d: DependantLike) => d.displayName || d.slug
    const named = (kind: string) => deps.filter((d) => d.kind === kind).map(shown)
    const others = deps.filter((d) => d.kind !== 'workflow' && d.kind !== 'transformation').map(shown)
    return { workflows: named('workflow'), transformations: named('transformation'), ...(others.length ? { others } : {}) }
}

/** The definition file's path in its repository, as workspace-api renders it. */
export function definitionPath(kind: DefinitionKind, slug: string): string {
    if (!slug) return ''
    return `${kind}s/${slug}.yaml`
}

/** The short form of a git sha, as the Console shows commits elsewhere. */
export function shortSha(sha: string): string {
    return sha.slice(0, 8)
}

/** True when the item and its file disagree in a way the user has to act on. */
export function hasDrift(x: DriftLike): boolean {
    return x.refusedBlobSha !== '' || x.deletionPending
}

type Translate = (key: string, params?: Record<string, unknown>, plural?: number) => string

/**
 * dependantsText words the dependants in the UI's language, e.g. "workflow
 * nightly and transformation marts" / "workflows a, b": the kind's noun is a
 * plural message (driftUi.uses.workflows / .transformations), the lists are
 * joined by Intl.ListFormat for the locale.
 */
export function dependantsText(d: Dependants, t: Translate, locale: string): string {
    const list = (names: string[]) => new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(names)
    const parts: string[] = []
    if (d.workflows.length) {
        parts.push(t('driftUi.uses.workflows', { names: list(d.workflows) }, d.workflows.length))
    }
    if (d.transformations.length) {
        parts.push(t('driftUi.uses.transformations', { names: list(d.transformations) }, d.transformations.length))
    }
    if (d.others?.length) {
        parts.push(list(d.others))
    }
    return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(parts)
}
