import { describe, expect, test } from 'bun:test'
import { create } from '@bufbuild/protobuf'
import { Code, ConnectError } from '@connectrpc/connect'
import { ValidationErrorsSchema, VersionConflictSchema } from './gen/pipeline_pb.js'
import { createI18n } from 'vue-i18n'
import { displayNameRefused, errorMessage, explainDisplayNames, explainVersionConflicts, versionConflict } from './errors'
import en from '../i18n/locales/en'
import cs from '../i18n/locales/cs'

const i18n = createI18n({ legacy: false, locale: 'en', messages: { en, cs } })
explainVersionConflicts(() => i18n.global.t('common.versionConflict'))

function conflict(): ConnectError {
    return new ConnectError('this pipeline was changed since it was read', Code.Aborted, undefined, [
        { desc: VersionConflictSchema, value: create(VersionConflictSchema, { currentVersion: '42', kind: 'pipeline' }) },
    ])
}

describe('versionConflict', () => {
    test('is a refused write against an older version', () => {
        expect(versionConflict(conflict())).toBe(true)
    })
    test('is not any other ABORTED, nor any other error', () => {
        expect(versionConflict(new ConnectError('file changed', Code.Aborted))).toBe(false)
        expect(versionConflict(new ConnectError('gone', Code.NotFound))).toBe(false)
        expect(versionConflict(new Error('x'))).toBe(false)
    })
})

describe('errorMessage', () => {
    test('says a conflict in the UI language, not the server English', () => {
        for (const locale of ['en', 'cs'] as const) {
            i18n.global.locale.value = locale
            const text = errorMessage(conflict(), 'fallback')
            expect(text).toBe(locale === 'en' ? en.common.versionConflict : cs.common.versionConflict)
            expect(text).not.toContain('since it was read')
        }
        i18n.global.locale.value = 'en'
    })
    test('keeps the server message otherwise', () => {
        expect(errorMessage(new ConnectError('bad cron', Code.InvalidArgument), 'fallback')).toBe('bad cron')
    })
})

function invalid(field: string): ConnectError {
    return new ConnectError('display name "Orders " starts or ends with a space', Code.InvalidArgument, undefined, [
        {
            desc: ValidationErrorsSchema,
            value: create(ValidationErrorsSchema, { violations: [{ field, description: 'starts or ends with a space' }] }),
        },
    ])
}

describe('displayNameRefused', () => {
    test('is a violation on display_name, and nothing else', () => {
        expect(displayNameRefused(invalid('display_name'))).toBe(true)
        expect(displayNameRefused(invalid('slug'))).toBe(false)
        expect(displayNameRefused(conflict())).toBe(false)
        expect(displayNameRefused(new Error('display_name'))).toBe(false)
    })

    test("errorMessage says it in the UI's language", () => {
        explainDisplayNames(() => i18n.global.t('common.displayNameSpaces'))
        expect(errorMessage(invalid('display_name'), 'fallback')).toBe(en.common.displayNameSpaces)
        i18n.global.locale.value = 'cs'
        expect(errorMessage(invalid('display_name'), 'fallback')).toBe(cs.common.displayNameSpaces)
        i18n.global.locale.value = 'en'
        // Another field keeps the server's text.
        expect(errorMessage(invalid('slug'), 'fallback')).toBe('display name "Orders " starts or ends with a space')
    })
})
