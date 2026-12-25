import { describe, expect, test } from 'bun:test'
import { createI18n } from 'vue-i18n'
import drift from '../i18n/locales/views/drift'
import { definitionPath, dependantsFrom, dependantsText, hasDependants, hasDrift, shortSha } from './drift'

const dep = (kind: string, slug: string, displayName = '') => ({ kind, slug, displayName })

function translator(locale: 'en' | 'cs') {
    const i18n = createI18n({
        legacy: false,
        locale,
        messages: { en: drift.en, cs: drift.cs },
        pluralRules: { cs: (n: number, len: number) => (len < 3 ? (n === 1 ? 0 : 1) : n === 1 ? 0 : n <= 4 ? 1 : 2) },
    })
    return (k: string, p?: Record<string, unknown>, n?: number) =>
        n === undefined ? i18n.global.t(k, p ?? {}) : i18n.global.t(k, p ?? {}, n)
}

describe('dependantsFrom', () => {
    test('splits the server\'s dependants by kind, in its order, by the name a user sees', () => {
        const d = dependantsFrom([dep('transformation', 'marts', 'Sales marts'), dep('workflow', 'adhoc'), dep('workflow', 'nightly', 'Nightly')])
        expect(d).toEqual({ workflows: ['adhoc', 'Nightly'], transformations: ['Sales marts'] })
        expect(hasDependants(d)).toBe(true)
    })

    test('none is no dependants', () => {
        expect(hasDependants(dependantsFrom([]))).toBe(false)
    })

    test('a kind this Console has no noun for still blocks, named without one', () => {
        const d = dependantsFrom([dep('dashboard', 'sales', 'Sales board'), dep('workflow', 'nightly')])
        expect(d).toEqual({ workflows: ['nightly'], transformations: [], others: ['Sales board'] })
        expect(hasDependants(dependantsFrom([dep('dashboard', 'sales')]))).toBe(true)
        expect(dependantsText(d, translator('en'), 'en')).toBe('workflow nightly and Sales board')
    })
})

describe('drift fields', () => {
    test('hasDrift is either field', () => {
        expect(hasDrift({ refusedBlobSha: '', deletionPending: false })).toBe(false)
        expect(hasDrift({ refusedBlobSha: 'abc', deletionPending: false })).toBe(true)
        expect(hasDrift({ refusedBlobSha: '', deletionPending: true })).toBe(true)
    })

    test('the definition path is the one workspace-api renders', () => {
        expect(definitionPath('pipeline', 'orders')).toBe('pipelines/orders.yaml')
        expect(definitionPath('transformation', 'marts')).toBe('transformations/marts.yaml')
        expect(definitionPath('workflow', 'nightly')).toBe('workflows/nightly.yaml')
        expect(definitionPath('workflow', '')).toBe('')
    })

    test('shortSha keeps eight characters', () => {
        expect(shortSha('0123456789abcdef')).toBe('01234567')
    })
})

describe('dependantsText', () => {
    test('one of each, in English', () => {
        const text = dependantsText({ workflows: ['nightly'], transformations: ['marts'] }, translator('en'), 'en')
        expect(text).toBe('workflow nightly and transformation marts')
    })

    test('several workflows take the plural', () => {
        const text = dependantsText({ workflows: ['a', 'b', 'c'], transformations: [] }, translator('en'), 'en')
        expect(text).toBe('workflows a, b, and c')
    })

    test('Czech joins with "a" and has text for every form', () => {
        const t = translator('cs')
        const text = dependantsText({ workflows: ['nightly'], transformations: ['marts', 'stg'] }, t, 'cs')
        // ICU may bind the one-letter "a" to the next word (a no-break space).
        expect(text.replace(/\u00a0/g, ' ')).toBe('workflow nightly a transformace marts a stg')
        for (const n of [1, 3, 7]) {
            const names = Array.from({ length: n }, (_, i) => `w${i}`)
            expect(dependantsText({ workflows: names, transformations: names }, t, 'cs')).not.toContain('driftUi')
        }
    })

    test('every message has a Czech counterpart', () => {
        const keys = (o: object, prefix = ''): string[] =>
            Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v as object, `${prefix}${k}.`) : [`${prefix}${k}`]))
        expect(keys(drift.cs).sort()).toEqual(keys(drift.en).sort())
    })
})
