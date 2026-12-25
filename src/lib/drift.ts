// Where a pipeline, transformation or workflow and its definition file in the
// workspace's git repository disagree (workspace-api 0.57: refused_blob_sha,
// deletion_pending), and what still uses a pipeline or a transformation.
//
// The server refuses to delete something a workflow step or a transformation
// trigger still names, and holds a deletion from git for the same reason. It
// says so in an English sentence and no structured detail, so the Console
// works the dependants out itself from the lists it can read: before the
// delete dialog, after a refusal, and to explain a held deletion.

/** The read fields that describe drift from the file, as the stubs carry them. */
export interface DriftLike {
    refusedBlobSha: string
    deletionPending: boolean
}

export type DefinitionKind = 'pipeline' | 'transformation' | 'workflow'

/** A target that can be in use: a pipeline or a transformation, by id. */
export interface UseTarget {
    kind: 'pipeline' | 'transformation'
    id: string
}

/** The parts of a workflow the lookup reads. */
export interface WorkflowRefs {
    name: string
    displayName: string
    slug: string
    steps: { kind: string; refId: string }[]
}

/** The parts of a transformation the lookup reads. */
export interface TransformationRefs {
    name: string
    displayName: string
    slug: string
    triggerAfterPipelineId: string
}

/** What still uses a target, by the name a user sees. Empty lists: nothing. */
export interface Dependants {
    workflows: string[]
    transformations: string[]
}

export function hasDependants(d: Dependants): boolean {
    return d.workflows.length + d.transformations.length > 0
}

function shownName(x: { name: string; displayName: string; slug: string }): string {
    return x.displayName || x.name || x.slug
}

/**
 * dependantsOf lists the workflows with a step that runs the target and, for a
 * pipeline, the transformations set to run after it — the same references the
 * server checks before a delete. Sorted and de-duplicated, so a workflow that
 * runs the target twice is named once.
 */
export function dependantsOf(
    target: UseTarget,
    workflows: readonly WorkflowRefs[],
    transformations: readonly TransformationRefs[],
): Dependants {
    const wf = workflows
        .filter((w) => w.steps.some((s) => s.kind === target.kind && s.refId === target.id))
        .map(shownName)
    const tr =
        target.kind === 'pipeline'
            ? transformations.filter((t) => t.triggerAfterPipelineId === target.id).map(shownName)
            : []
    const uniq = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b))
    return { workflows: uniq(wf), transformations: uniq(tr) }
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
    return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(parts)
}
