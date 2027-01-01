import { describe, expect, test } from 'bun:test'
import {
    CAPABILITIES,
    MCP_TOOLS,
    TOKEN_PLACEHOLDER,
    CLAUDE_AI_CLIENT_ID,
    apiKeyValue,
    bearerValue,
    canOperate,
    claudeSignIn,
    defaultTokenName,
    capabilitiesByScope,
    clientSnippet,
    daysLeft,
    accessTokenAvailability,
    agentGuidesOffered,
    mcpAvailability,
    mcpEndpoint,
    resolveMcpEndpoint,
    revokeReasonKey,
    SCOPE_INSPECT,
    SCOPE_MANAGE,
    SCOPE_READ,
    SCOPE_WRITE,
    scopeChanges,
    scopeLabel,
    scopesFor,
    apiSnippet,
    sortTokens,
    tokenState,
    tokenViolationField,
    validateTokenName,
} from './agents'
import { RevokeReason } from '../api/gen/access_token_pb.js'

const DAY = 86_400_000
const NOW = Date.parse('2026-11-14T12:00:00Z')
const inDays = (d: number) => new Date(NOW + d * DAY).toISOString()

describe('accessTokenAvailability', () => {
    test('follows capabilities.access_tokens, whatever MCP says', () => {
        expect(accessTokenAvailability(true, false)).toBe('enabled')
        expect(accessTokenAvailability(true, undefined)).toBe('enabled')
        expect(accessTokenAvailability(false, false)).toBe('disabled')
        expect(accessTokenAvailability(false, true)).toBe('disabled')
    })
    test('a box older than the field: tokens exactly with MCP', () => {
        expect(accessTokenAvailability(undefined, true)).toBe('enabled')
        expect(accessTokenAvailability(undefined, false)).toBe('disabled')
    })
    test('probes only a box too old to say either', () => {
        expect(accessTokenAvailability(undefined, undefined)).toBe('probe')
    })
})

describe('agentGuidesOffered', () => {
    test('only while /mcp is served, or a probed old box', () => {
        expect(agentGuidesOffered(true)).toBe(true)
        expect(agentGuidesOffered(false)).toBe(false)
        expect(agentGuidesOffered(undefined)).toBe(true)
    })
})

describe('mcpAvailability', () => {
    test('follows the advertised capability', () => {
        expect(mcpAvailability(true)).toBe('enabled')
        expect(mcpAvailability(false)).toBe('disabled')
    })
    test('probes only a box too old to advertise it', () => {
        expect(mcpAvailability(undefined)).toBe('probe')
    })
})

describe('resolveMcpEndpoint', () => {
    test('prefers the endpoint the box advertises', () => {
        expect(resolveMcpEndpoint('https://data.example.com/mcp', 'https://api.example.com')).toBe('https://data.example.com/mcp')
    })
    test('derives it from the API base when none is advertised', () => {
        expect(resolveMcpEndpoint('', 'https://api.example.com/')).toBe('https://api.example.com/mcp')
        expect(resolveMcpEndpoint('  ', 'https://api.example.com')).toBe('https://api.example.com/mcp')
    })
})

describe('mcpEndpoint', () => {
    test('appends /mcp to the API base', () => {
        expect(mcpEndpoint('https://api.example.com')).toBe('https://api.example.com/mcp')
    })
    test('tolerates trailing slashes and whitespace in the configured base', () => {
        expect(mcpEndpoint(' https://api.example.com// ')).toBe('https://api.example.com/mcp')
    })
    test('keeps a path prefix', () => {
        expect(mcpEndpoint('https://example.com/api/')).toBe('https://example.com/api/mcp')
    })
})

describe('clientSnippet', () => {
    const url = 'https://api.example.com/mcp'

    test('Claude Code: one claude mcp add line at user scope, placeholder until a token exists', () => {
        const s = clientSnippet('claude-code', url, '')
        expect(s).toBe(
            `claude mcp add --transport http --scope user fairtier ${url} --header "Authorization: Bearer ${TOKEN_PLACEHOLDER}"`,
        )
        expect(s).not.toContain('\n')
        expect(s).not.toContain('--scope project')
    })

    test('Claude Code: the secret replaces the placeholder', () => {
        const s = clientSnippet('claude-code', url, 'ftw_abc')
        expect(s).toContain('--header "Authorization: Bearer ftw_abc"')
        expect(s).not.toContain(TOKEN_PLACEHOLDER)
    })

    test('generic: URL and header spelled out', () => {
        const s = clientSnippet('generic', url, '')
        expect(s).toContain(url)
        expect(s).toContain(`Authorization: Bearer ${TOKEN_PLACEHOLDER}`)
    })
})

describe('bearerValue', () => {
    test('carries the scheme, as Claude sends a request header verbatim', () => {
        expect(bearerValue('ftw_abc')).toBe('Bearer ftw_abc')
        expect(bearerValue('')).toBe(`Bearer ${TOKEN_PLACEHOLDER}`)
    })
})

describe('apiKeyValue', () => {
    test('is the token without a scheme, or the placeholder', () => {
        expect(apiKeyValue('ftw_abc')).toBe('ftw_abc')
        expect(apiKeyValue('')).toBe(TOKEN_PLACEHOLDER)
    })
})

describe('claudeSignIn', () => {
    test("on when the workspace accepts claude.ai's sign-in", () => {
        expect(claudeSignIn(true, ['other', CLAUDE_AI_CLIENT_ID])).toBe(true)
    })
    test('off without the capability, or without claude.ai among the clients', () => {
        expect(claudeSignIn(false, [CLAUDE_AI_CLIENT_ID])).toBe(false)
        expect(claudeSignIn(undefined, undefined)).toBe(false)
        expect(claudeSignIn(true, [])).toBe(false)
        expect(claudeSignIn(true, ['https://claude.ai.evil.example/metadata'])).toBe(false)
    })
})

describe('defaultTokenName', () => {
    test('names the token after the client it is created for', () => {
        expect(defaultTokenName('claude')).toBe('Claude')
        expect(defaultTokenName('claude-code')).toBe('Claude Code')
        expect(defaultTokenName('generic')).toBe('')
    })
})

describe('scopes', () => {
    test('read only asks for read; operate asks for both', () => {
        expect(scopesFor('read')).toEqual(['workspace:read'])
        expect(scopesFor('operate')).toEqual(['workspace:read', 'workspace:write'])
        expect(scopesFor('manage')).toEqual(['workspace:manage'])
        expect(scopesFor('inspect')).toEqual(['workspace:inspect'])
    })
    test('write is what makes a token able to operate', () => {
        expect(canOperate(['workspace:read'])).toBe(false)
        expect(canOperate(['workspace:read', 'workspace:write'])).toBe(true)
        expect(canOperate(['workspace:write'])).toBe(true)
    })
    test('chip labels drop the namespace', () => {
        expect(scopeLabel('workspace:write')).toBe('write')
        expect([SCOPE_READ, SCOPE_WRITE, SCOPE_MANAGE, SCOPE_INSPECT].map(scopeChanges)).toEqual([false, true, true, false])
        expect(scopeLabel('other')).toBe('other')
    })
})

describe('tokenState', () => {
    test('active with plenty of time left', () => {
        expect(tokenState({ expiresAt: inDays(30), revokedAt: '' }, NOW)).toBe('active')
    })
    test('expiring inside the 14-day window, not at its edge', () => {
        expect(tokenState({ expiresAt: inDays(13.9), revokedAt: '' }, NOW)).toBe('expiring')
        expect(tokenState({ expiresAt: inDays(14), revokedAt: '' }, NOW)).toBe('active')
    })
    test('expired at and after the instant', () => {
        expect(tokenState({ expiresAt: inDays(0), revokedAt: '' }, NOW)).toBe('expired')
        expect(tokenState({ expiresAt: inDays(-3), revokedAt: '' }, NOW)).toBe('expired')
    })
    test('revoked wins over expired', () => {
        expect(tokenState({ expiresAt: inDays(-3), revokedAt: inDays(-5) }, NOW)).toBe('revoked')
    })
    test('an unparseable expiry is not a reason to alarm anyone', () => {
        expect(tokenState({ expiresAt: '', revokedAt: '' }, NOW)).toBe('active')
    })
})

describe('daysLeft', () => {
    test('rounds up partial days', () => {
        expect(daysLeft(inDays(2.2), NOW)).toBe(3)
        expect(daysLeft(inDays(0.1), NOW)).toBe(1)
    })
    test('zero when expired or unparseable', () => {
        expect(daysLeft(inDays(-1), NOW)).toBe(0)
        expect(daysLeft('nope', NOW)).toBe(0)
    })
})

test('sortTokens keeps usable tokens first, preserving server order within each half', () => {
    const tokens = [
        { id: 'revoked', expiresAt: inDays(30), revokedAt: inDays(-1) },
        { id: 'a', expiresAt: inDays(30), revokedAt: '' },
        { id: 'expired', expiresAt: inDays(-1), revokedAt: '' },
        { id: 'b', expiresAt: inDays(3), revokedAt: '' },
    ]
    expect(sortTokens(tokens, NOW).map((t) => t.id)).toEqual(['a', 'b', 'revoked', 'expired'])
})

describe('form', () => {
    test('name is required and at most 100 characters', () => {
        expect(validateTokenName('  ')).toBe('required')
        expect(validateTokenName('x'.repeat(101))).toBe('tooLong')
        expect(validateTokenName(' laptop ')).toBeNull()
    })
    test('server field names map onto the form', () => {
        expect(tokenViolationField('name')).toBe('name')
        expect(tokenViolationField('scopes')).toBe('scopes')
        expect(tokenViolationField('expires_in_days')).toBe('expiresInDays')
        expect(tokenViolationField('id')).toBeNull()
    })
})

describe('the capability table', () => {
    test('covers every tool exactly once, under the tool’s own scope', () => {
        const covered = CAPABILITIES.flatMap((c) => c.tools.map((tool) => ({ tool, scope: c.scope })))
        expect(covered.map((c) => c.tool).sort()).toEqual(MCP_TOOLS.map((t) => t.name).sort())
        for (const { tool, scope } of covered) {
            expect(MCP_TOOLS.find((t) => t.name === tool)?.scope).toBe(scope)
        }
    })
    test('groups read first', () => {
        expect(capabilitiesByScope().map((g) => g.scope)).toEqual(['read', 'write'])
    })
})

describe('revokeReasonKey', () => {
    const live = { expiresAt: '2099-01-01T00:00:00Z', revokedAt: '' }
    const gone = { expiresAt: '2099-01-01T00:00:00Z', revokedAt: '2026-01-01T00:00:00Z' }
    test('null while not revoked, whatever the reason field says', () => {
        expect(revokeReasonKey({ ...live, revokedReason: RevokeReason.ADMIN })).toBeNull()
    })
    test('maps each reason', () => {
        expect(revokeReasonKey({ ...gone, revokedReason: RevokeReason.OWNER })).toBe('owner')
        expect(revokeReasonKey({ ...gone, revokedReason: RevokeReason.ADMIN })).toBe('admin')
        expect(revokeReasonKey({ ...gone, revokedReason: RevokeReason.OWNER_REMOVED })).toBe('ownerRemoved')
    })
    test('a revocation without a reason (older workspace-api) is the owner\'s', () => {
        expect(revokeReasonKey({ ...gone, revokedReason: RevokeReason.UNSPECIFIED })).toBe('owner')
        expect(revokeReasonKey(gone)).toBe('owner')
    })
})

describe('apiSnippet', () => {
    test('lists the pipelines with the token, or the placeholder', () => {
        const snippet = apiSnippet('https://api.example.test/', 'ftw_abc')
        expect(snippet).toContain('https://api.example.test/pipeline.v1.PipelineService/ListPipelines')
        expect(snippet).toContain('Authorization: Bearer ftw_abc')
        expect(apiSnippet('https://api.example.test', '')).toContain(`Bearer ${TOKEN_PLACEHOLDER}`)
    })
})
