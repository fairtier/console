import { Code, ConnectError } from "@connectrpc/connect"
import { ValidationErrorsSchema, VersionConflictSchema, type FieldViolation } from "./gen/pipeline_pb.js"

// errorMessage extracts a human-readable message from any thrown value.
// For a ConnectError it returns `rawMessage` — the server text without the
// "[invalid_argument] " code prefix that `.message` carries — falling back to
// the caller-supplied string for network failures or non-Error throws.
//
// A write refused because the resource changed since it was read (see
// versionConflict) says so in the UI's language, whatever the caller's
// fallback: the server's sentence is English and the fix is the same
// everywhere. The text comes from explainVersionConflicts.
export function errorMessage(err: unknown, fallback: string): string {
    const conflict = versionConflict(err) ? conflictText() : ""
    if (conflict) {
        return conflict
    }
    // A refused display name, likewise (see displayNameRefused).
    const spaces = displayNameRefused(err) ? displayNameText() : ""
    if (spaces) {
        return spaces
    }
    if (err instanceof ConnectError) {
        return err.rawMessage || fallback
    }
    if (err instanceof Error && err.message) {
        return err.message
    }
    return fallback
}

// fieldViolations pulls structured per-field validation errors out of a
// ConnectError's details (attached server-side via WithDetails). Returns an
// empty array when there are none, so callers can always iterate safely.
export function fieldViolations(err: unknown): FieldViolation[] {
    if (err instanceof ConnectError) {
        const detail = err.findDetails(ValidationErrorsSchema)[0]
        if (detail) return detail.violations
    }
    return []
}

// displayNameRefused reports whether a save was refused for the display name
// it sent (INVALID_ARGUMENT with a violation on display_name): one that
// starts or ends with whitespace, or is only whitespace, which workspace-api
// refuses for every kind of resource since 0.87.0. The server's text is
// English: a form shows common.displayNameSpaces on its name input instead
// of a toast, and errorMessage says it in the UI's language too (a save
// that resends a name stored before the rule, a pause from a list).
export function displayNameRefused(err: unknown): boolean {
    return fieldViolations(err).some((v) => v.field === 'display_name')
}

let displayNameText: () => string = () => ""

// explainDisplayNames sets what errorMessage says for a refused display name;
// src/i18n registers it, as explainVersionConflicts. Unset, the server's
// message is used.
export function explainDisplayNames(text: () => string): void {
    displayNameText = text
}

// versionConflict reports whether a write was refused because the resource
// changed since the version the Console read and sent as expected_version
// (ABORTED with a VersionConflict detail). Nothing was written; the fix is
// to load it again and redo the change.
export function versionConflict(err: unknown): boolean {
    return err instanceof ConnectError && err.code === Code.Aborted && err.findDetails(VersionConflictSchema).length > 0
}

let conflictText: () => string = () => ""

// explainVersionConflicts sets what errorMessage says for a version
// conflict; src/i18n registers its translation, so this module stays free
// of the i18n setup (and loadable in unit tests). Unset, the server's
// message is used.
export function explainVersionConflicts(text: () => string): void {
    conflictText = text
}
