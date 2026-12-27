import { describe, expect, test } from 'bun:test'
import { DISPLAY_NAME_PATTERN, displayNameRefusedLocally } from './displayName'

const schema = (await Bun.file(new URL('../api/gen/pipeline.schema.json', import.meta.url)).json()) as {
    properties: { display_name: { pattern: string } }
}

describe('displayNameRefusedLocally', () => {
    test('is the published schema pattern, character for character', () => {
        expect(DISPLAY_NAME_PATTERN).toBe(schema.properties.display_name.pattern)
    })

    test('allows names without whitespace at their ends, and empty', () => {
        for (const ok of ['', 'Finance', 'Sales  (raw)', 'a', 'Přehled tržeb', '﻿BOM']) {
            expect(displayNameRefusedLocally(ok)).toBe(false)
        }
    })

    test("refuses what Go's strings.TrimSpace would change", () => {
        for (const bad of [' Finance', 'Finance ', '\tx', 'x\n', '\u0085x', 'x ', 'x　', '   ', ' ']) {
            expect(displayNameRefusedLocally(bad)).toBe(true)
        }
    })
})
