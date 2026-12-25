// A pipeline's name (the API's `slug`) is a lowercase DNS label, unique in the
// workspace and fixed when the pipeline is created: it is the path of the
// pipeline's file in the workspace repository (pipelines/<name>.yaml) and what
// files refer to it by. The display name is the label and can change.
//
// derivePipelineName mirrors workspace-api's DerivePipelineName, so the name
// the form proposes is the one the server would derive; the server stays the
// judge (and adds -2, -3 … when the name is taken).

const MAX_LEN = 63
const NAME_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

// Lowercase Latin letters NFD does not split into a base letter and a mark.
const SPELLED_OUT: Record<string, string> = {
    ß: 'ss',
    ł: 'l',
    đ: 'd',
    ð: 'd',
    ø: 'o',
    æ: 'ae',
    œ: 'oe',
    þ: 'th',
    ı: 'i',
}

export function isValidPipelineName(name: string): boolean {
    return NAME_RE.test(name)
}

// Transformations and workflows are named by the same rule (their files are
// transformations/<name>.yaml and workflows/<name>.yaml).
export const isValidResourceName = isValidPipelineName

/** "Přehled tržeb 2026" → "prehled-trzeb-2026"; "" when nothing usable is left. */
export function derivePipelineName(displayName: string): string {
    let out = ''
    let lastDash = true // no leading dash
    for (const ch of displayName.toLowerCase().normalize('NFD')) {
        if (/\p{Mn}/u.test(ch)) continue // the accent of the letter before
        const spelled = SPELLED_OUT[ch]
        if (spelled !== undefined) {
            out += spelled
            lastDash = false
        } else if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) {
            out += ch
            lastDash = false
        } else if (!lastDash) {
            out += '-'
            lastDash = true
        }
    }
    out = out.replace(/^-+|-+$/g, '')
    if (out.length > MAX_LEN) out = out.slice(0, MAX_LEN).replace(/-+$/, '')
    return out
}

export const deriveResourceName = derivePipelineName
