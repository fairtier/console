import { describe, expect, test } from 'bun:test'
import { commitRepo, commitUrl, gitWebFrom } from './gitLinks'

const SHA = '0123456789abcdef0123456789abcdef01234567'

describe('the git web address', () => {
    test('needs both halves, and only a web address', () => {
        expect(gitWebFrom('https://git.example.com/', 'owner')).toEqual({ base: 'https://git.example.com', owner: 'owner' })
        expect(gitWebFrom('https://git.example.com', '')).toBeNull()
        expect(gitWebFrom(undefined, 'owner')).toBeNull()
        expect(gitWebFrom('not a url', 'owner')).toBeNull()
        expect(gitWebFrom('javascript:alert(1)', 'owner')).toBeNull()
        expect(gitWebFrom('https://git.example.com/?a=1#x', 'owner')).toEqual({ base: 'https://git.example.com', owner: 'owner' })
    })

    test('a commit links to its page, and nothing else does', () => {
        const web = gitWebFrom('https://git.example.com/sub/', 'owner')
        expect(commitUrl(web, 'transformations', SHA)).toBe(`https://git.example.com/sub/owner/transformations/commit/${SHA}`)
        expect(commitUrl(null, 'transformations', SHA)).toBe('')
        expect(commitUrl(web, '', SHA)).toBe('')
        expect(commitUrl(web, 'transformations', 'main')).toBe('')
        expect(commitUrl(web, 'transformations', '../../x')).toBe('')
    })
})

describe('the repository of an event commit', () => {
    test('the file the commit wrote names it', () => {
        const ev = { detail: { files: [{ repo: 'pipelines', commit: 'aaa' }, { repo: 'workflows', commit: SHA }] } }
        expect(commitRepo(ev, SHA)).toBe('workflows')
    })

    test("a git event's one file names it for every commit", () => {
        const ev = { detail: { files: [{ repo: 'rill', commit: '' }] } }
        expect(commitRepo(ev, SHA)).toBe('rill')
    })

    test('a repository file names it, and files of two repositories name none', () => {
        expect(commitRepo({ detail: { files: [] }, resource: { kind: 'repo_file', name: 'rill:dashboards/a.yaml' } }, SHA)).toBe('rill')
        expect(commitRepo({ detail: { files: [{ repo: 'a', commit: '' }, { repo: 'b', commit: '' }] } }, SHA)).toBe('')
        expect(commitRepo({ resource: { kind: 'pipeline', name: 'orders' } }, SHA)).toBe('')
        expect(commitRepo({ detail: { files: [{ repo: 'rill', commit: '' }], truncated: true } }, SHA)).toBe('')
    })
})
