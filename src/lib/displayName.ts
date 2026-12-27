// A display name — the label of a pipeline, transformation, workflow,
// connection or warehouse — is stored exactly as written, so workspace-api
// (0.87.0 on) refuses one that starts or ends with whitespace, or is only
// whitespace, on every kind: "Finance" and "Finance " would look like one
// name. Empty is allowed (the default on a create, the current name on an
// update).
//
// The forms check it before they send anything, by the server's own rule:
// a refused Google connection would otherwise cost a second consent popup,
// and a refused inline transformation create would leave its model file
// committed. Whitespace here is what Go's strings.TrimSpace removes
// (unicode.IsSpace), which is not JavaScript's trim(): that keeps U+0085 and
// removes U+FEFF. DISPLAY_NAME_PATTERN is, character for character, the
// pattern the published pipeline schema carries on display_name
// (displayName.test.ts holds the two together), so the browser refuses
// exactly what the server does.

const SPACE = '\\x09-\\x0d\\x20\\x85\\xa0  -     　'

export const DISPLAY_NAME_PATTERN = `^([^${SPACE}]([\\s\\S]*[^${SPACE}])?)?$`

const DISPLAY_NAME_RE = new RegExp(DISPLAY_NAME_PATTERN)

/** Whether workspace-api would refuse name as a display name. */
export function displayNameRefusedLocally(name: string): boolean {
    return !DISPLAY_NAME_RE.test(name)
}
