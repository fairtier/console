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
