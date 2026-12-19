import { describe, expect, test } from 'bun:test'
import { markSaved, type RepoBuffer } from './repoBuffer'

function buffer(content: string): RepoBuffer {
    return { path: 'metrics/orders.yaml', content, sha: 'old', dirty: true }
}

describe('markSaved', () => {
    test('a buffer untouched during the save is clean, at the new sha', () => {
        const b = buffer('a: 1\n')
        markSaved(b, 'a: 1\n', 'new')
        expect(b).toMatchObject({ sha: 'new', dirty: false, content: 'a: 1\n' })
    })

    test('text typed while the save was in flight stays unsaved, and the next save is guarded by the new sha', () => {
        const b = buffer('a: 1\n')
        const sent = b.content
        b.content = 'a: 1\nb: 2\n'
        markSaved(b, sent, 'new')
        expect(b).toMatchObject({ sha: 'new', dirty: true, content: 'a: 1\nb: 2\n' })
    })

    test('an edit undone before the save returned leaves the buffer clean', () => {
        const b = buffer('a: 1\n')
        const sent = b.content
        b.content = 'a: 12\n'
        b.content = 'a: 1\n'
        markSaved(b, sent, 'new')
        expect(b.dirty).toBe(false)
    })
})
