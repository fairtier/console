// Pure helpers for the Machine page (machine.v1.MachineService). Kept out of
// the view so the thresholds and the "unknown" mapping are unit-tested.

import type { Application } from '../api/gen/machine_pb'

/**
 * Why workspace-api could not read a part, as a locale key under
 * `machineUi.reason`, or null for a reason this build does not know (a newer
 * API): the view then shows the server's own words.
 */
export type ReasonKey = 'notPermitted' | 'notFound' | 'notOnKubernetes' | 'unavailable'

export function reasonKey(reason: string): ReasonKey | null {
    switch (reason.trim().toLowerCase()) {
        case 'not permitted':
            return 'notPermitted'
        case 'not found':
            return 'notFound'
        case 'not on kubernetes':
            return 'notOnKubernetes'
        case 'unavailable':
            return 'unavailable'
        default:
            return null
    }
}

/** 1536 → "1.5 KB": binary units, one decimal under 10. */
export function formatBytes(bytes: number | bigint): string {
    let n = Number(bytes)
    if (!Number.isFinite(n) || n < 0) return '—'
    const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
    let i = 0
    while (n >= 1024 && i < units.length - 1) {
        n /= 1024
        i++
    }
    const digits = i === 0 || n >= 10 ? 0 : 1
    // 1023.7 KB would print as "1024 KB": carry it into the next unit.
    if (Number(n.toFixed(digits)) >= 1024 && i < units.length - 1) {
        n /= 1024
        i++
        return `${n.toFixed(1)} ${units[i]}`
    }
    return `${n.toFixed(digits)} ${units[i]}`
}

/** Hours between an RFC 3339 time and `now`; null for an empty or bad time. */
export function ageHours(iso: string, now: number): number | null {
    if (!iso) return null
    const at = Date.parse(iso)
    if (Number.isNaN(at)) return null
    return Math.max(0, (now - at) / 3_600_000)
}

/** workspace-api's own threshold for a backup that needs a look (36 h). */
export const BACKUP_STALE_HOURS = 36

export type Tone = 'ok' | 'warn' | 'err'

/**
 * A meter's tone from how full it is, in percent. workspace-api flags under
 * 10% memory available and over 90% disk used; the meter turns amber a step
 * before that, red at it.
 */
export function usedTone(usedPercent: number): Tone {
    if (usedPercent > 90) return 'err'
    if (usedPercent > 80) return 'warn'
    return 'ok'
}

/** Clamped to 0–100 for a meter's width. */
export function clampPercent(p: number): number {
    if (!Number.isFinite(p)) return 0
    return Math.min(100, Math.max(0, p))
}

/** The applications that are not both Synced and Healthy. */
export function appsNeedingLook(apps: readonly Application[]): Application[] {
    return apps.filter((a) => a.syncStatus !== 'Synced' || a.healthStatus !== 'Healthy')
}

/** A git revision as people read it: a 40/64-hex sha shortened to 7. */
export function shortRevision(rev: string): string {
    return /^[0-9a-f]{40}([0-9a-f]{24})?$/i.test(rev) ? rev.slice(0, 7) : rev
}
