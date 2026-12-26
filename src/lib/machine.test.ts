import { describe, expect, test } from 'bun:test'
import { create } from '@bufbuild/protobuf'
import { ApplicationSchema } from '../api/gen/machine_pb'
import { ageHours, appsNeedingLook, clampPercent, formatBytes, reasonKey, shortRevision, usedTone } from './machine'

describe('reasonKey', () => {
    test('maps the reasons workspace-api documents', () => {
        expect(reasonKey('not permitted')).toBe('notPermitted')
        expect(reasonKey('not found')).toBe('notFound')
        expect(reasonKey('not on Kubernetes')).toBe('notOnKubernetes')
        expect(reasonKey('unavailable')).toBe('unavailable')
    })
    test('an unknown reason is left to the server\'s own words', () => {
        expect(reasonKey('the moon is in the way')).toBeNull()
    })
})

describe('formatBytes', () => {
    test('binary units, one decimal under 10', () => {
        expect(formatBytes(0)).toBe('0 B')
        expect(formatBytes(512)).toBe('512 B')
        expect(formatBytes(1536)).toBe('1.5 KB')
        expect(formatBytes(20n * 1024n * 1024n)).toBe('20 MB')
        expect(formatBytes(4n * 1024n ** 3n)).toBe('4.0 GB')
        expect(formatBytes(1024 * 1024 - 1)).toBe('1.0 MB')
    })
    test('nonsense is a dash', () => {
        expect(formatBytes(-1)).toBe('—')
    })
})

describe('ageHours', () => {
    const now = Date.parse('2026-12-26T12:00:00Z')
    test('hours since the time', () => {
        expect(ageHours('2026-12-26T06:00:00Z', now)).toBe(6)
    })
    test('empty or unreadable is null, a time ahead is zero', () => {
        expect(ageHours('', now)).toBeNull()
        expect(ageHours('yesterday', now)).toBeNull()
        expect(ageHours('2026-12-27T00:00:00Z', now)).toBe(0)
    })
})

describe('usedTone and clampPercent', () => {
    test('amber above 80, red above 90', () => {
        expect(usedTone(50)).toBe('ok')
        expect(usedTone(85)).toBe('warn')
        expect(usedTone(95)).toBe('err')
    })
    test('clamps', () => {
        expect(clampPercent(-3)).toBe(0)
        expect(clampPercent(140)).toBe(100)
        expect(clampPercent(Number.NaN)).toBe(0)
    })
})

describe('appsNeedingLook', () => {
    const app = (name: string, syncStatus: string, healthStatus: string) =>
        create(ApplicationSchema, { name, syncStatus, healthStatus })
    test('keeps what is not both Synced and Healthy', () => {
        const apps = [app('a', 'Synced', 'Healthy'), app('b', 'OutOfSync', 'Healthy'), app('c', 'Synced', 'Degraded')]
        expect(appsNeedingLook(apps).map((a) => a.name)).toEqual(['b', 'c'])
    })
})

describe('shortRevision', () => {
    test('a sha is shortened, a branch name is not', () => {
        expect(shortRevision('0123456789abcdef0123456789abcdef01234567')).toBe('0123456')
        expect(shortRevision('master')).toBe('master')
    })
})
