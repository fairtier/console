import { describe, expect, test } from 'bun:test'
import { derivePipelineName, isValidPipelineName } from './pipelineName'

describe('derivePipelineName', () => {
    // The same cases as workspace-api's TestDerivePipelineName: the form must
    // propose the name the server would derive.
    const cases: Record<string, string> = {
        'NYC Taxi Trips': 'nyc-taxi-trips',
        'Basic Auth test': 'basic-auth-test',
        'My File': 'my-file',
        Účty: 'ucty',
        'Přehled tržeb 2026': 'prehled-trzeb-2026',
        'Straße / Łódź': 'strasse-lodz',
        'merge-0.27-check': 'merge-0-27-check',
        日本: '',
        '  --  ': '',
        ['ab '.repeat(40)]: 'ab-'.repeat(21).replace(/-$/, ''),
    }
    for (const [input, want] of Object.entries(cases)) {
        test(JSON.stringify(input), () => {
            const got = derivePipelineName(input)
            expect(got).toBe(want)
            if (got !== '') expect(isValidPipelineName(got)).toBe(true)
        })
    }
})

describe('isValidPipelineName', () => {
    test('DNS labels', () => {
        for (const ok of ['a', 'orders', 'nyc-taxi-trips', 'a--b', '0', 'a'.repeat(63)]) {
            expect(isValidPipelineName(ok)).toBe(true)
        }
        for (const bad of ['', '-a', 'a-', 'Orders', 'my_file', 'a.b', 'a b', 'účty', 'a'.repeat(64)]) {
            expect(isValidPipelineName(bad)).toBe(false)
        }
    })
})
