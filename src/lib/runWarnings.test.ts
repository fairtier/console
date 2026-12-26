import { describe, expect, test } from 'bun:test'
import { createI18n } from 'vue-i18n'
import pipelines from '../i18n/locales/views/pipelines'
import { KNOWN_WARNING_CODES, runWarningCodeLabel, runWarningText, runWarningsTitle } from './runWarnings'

function translator(locale: 'en' | 'cs') {
    const i18n = createI18n({ legacy: false, locale, messages: { en: pipelines.en, cs: pipelines.cs } })
    return (key: string, params: Record<string, string>) => i18n.global.t(key, params)
}

const fallback = {
    code: 'paginator_fallback',
    message: 'resource orders: no paginator was detected; only the first page was loaded',
    params: { resource: 'orders' },
}

describe('runWarningText', () => {
    test('a known code is translated, with its params filled in', () => {
        const en = runWarningText(fallback, translator('en'))
        expect(en).toContain('orders')
        expect(en).toStartWith('Only the first page of')
        expect(en).not.toContain('{resource}')
        const cs = runWarningText(fallback, translator('cs'))
        expect(cs).toContain('orders')
        expect(cs).not.toBe(en)
    })

    test('every known code has text in both languages', () => {
        for (const [code, needs] of KNOWN_WARNING_CODES) {
            for (const locale of ['en', 'cs'] as const) {
                const params = Object.fromEntries(needs.map((p) => [p, 'x']))
                const text = runWarningText({ code, message: '', params }, translator(locale))
                expect(text).not.toContain('pipelinesUi.runWarnings')
            }
        }
    })

    test("an unknown code shows the server's message", () => {
        const w = { code: 'something_new', message: 'A newer worker says hello.', params: { x: '1' } }
        expect(runWarningText(w, translator('en'))).toBe('A newer worker says hello.')
    })

    test('a known code missing its params falls back to the message', () => {
        expect(runWarningText({ ...fallback, params: {} }, translator('en'))).toBe(fallback.message)
    })

    test('the count label pluralises in both languages', () => {
        const i18n = (locale: 'en' | 'cs') =>
            createI18n({ legacy: false, locale, messages: { en: pipelines.en, cs: pipelines.cs } }).global
        expect(i18n('en').t('pipelinesUi.runWarnings.count', { n: 1 }, 1)).toBe('1 warning')
        expect(i18n('en').t('pipelinesUi.runWarnings.count', { n: 2 }, 2)).toBe('2 warnings')
        expect(i18n('cs').t('pipelinesUi.runWarnings.count', { n: 2 }, 2)).toBe('2 varování')
    })

    test('an unknown code with no message shows the code', () => {
        expect(runWarningText({ code: 'something_new', message: '', params: {} }, translator('cs'))).toBe('something_new')
    })

    test('a badge title lists every warning, one per line', () => {
        const unknown = { code: 'something_new', message: 'A newer worker says hello.', params: {} }
        const title = runWarningsTitle([fallback, unknown], translator('en'))
        expect(title.split('\n')).toEqual([runWarningText(fallback, translator('en')), 'A newer worker says hello.'])
        expect(runWarningsTitle([], translator('en'))).toBe('')
    })
})

describe('runWarningCodeLabel', () => {
    test('every known code has a short label in both languages', () => {
        for (const code of KNOWN_WARNING_CODES.keys()) {
            for (const locale of ['en', 'cs'] as const) {
                const label = runWarningCodeLabel(code, translator(locale))
                expect(label).not.toContain('pipelinesUi.runWarnings')
                expect(label).not.toContain('{')
            }
        }
    })
    test('an unknown code shows as itself', () => {
        expect(runWarningCodeLabel('brand_new_code', translator('en'))).toBe('brand_new_code')
    })
})
