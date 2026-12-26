// Pipeline run warnings: a run that succeeded but did something the user
// should know about — dlt found no paginator and read one page only, say.
//
// The wire carries a stable `code`, a ready English `message`, and `params`
// to interpolate. The Console translates the codes it knows and shows the
// box's own message for any it does not, so a newer worker's warning still
// reaches the user instead of disappearing.

/** The shape of a run warning, as the PipelineRun stub carries it. */
export interface RunWarningLike {
    code: string
    message: string
    params: { [key: string]: string }
}

/**
 * The codes this build has text for, under pipelinesUi.runWarnings.codes.<code>,
 * with the params each text interpolates.
 */
export const KNOWN_WARNING_CODES: ReadonlyMap<string, string[]> = new Map([['paginator_fallback', ['resource']]])

type Translate = (key: string, params: Record<string, string>) => string

/**
 * runWarningText is the line to show for one warning: the translated text for
 * a known code with its params filled in, otherwise the server's message
 * (or the bare code when even that is empty).
 */
export function runWarningText(w: RunWarningLike, t: Translate): string {
    const needs = KNOWN_WARNING_CODES.get(w.code)
    // A known code missing a param it interpolates reads worse than the box's
    // own sentence, so that case falls back too.
    if (needs && needs.every((p) => w.params[p])) return t(`pipelinesUi.runWarnings.codes.${w.code}`, { ...w.params })
    return w.message || w.code
}

/**
 * runWarningsTitle is every warning's line, one per line: the tooltip of a
 * badge that only counts them (a pipeline's last run, a workflow step).
 */
export function runWarningsTitle(ws: readonly RunWarningLike[], t: Translate): string {
    return ws.map((w) => runWarningText(w, t)).join('\n')
}
