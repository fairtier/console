import { describe, expect, test } from 'bun:test'
import { isServiceAccountName } from './serviceAccountName'

describe('isServiceAccountName', () => {
  test('takes a DNS label', () => {
    for (const ok of ['a', 'etl-bot', 'dbt2', '0x', 'a'.repeat(63)]) expect(isServiceAccountName(ok)).toBe(true)
  })
  test('refuses anything else', () => {
    for (const bad of ['', 'Jane', 'jane_doe', '-jane', 'jane-', 'jane.doe', 'jane doe', 'ján', 'a'.repeat(64)])
      expect(isServiceAccountName(bad)).toBe(false)
  })
})
