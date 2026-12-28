/**
 * action-gate-mcp.test.ts — MCP adapter tests
 */

import { describe, it, expect } from 'vitest';
import {
  applyPolicyMode,
  evaluateMcp,
  isNetworkEnabledTool,
  loadMcpPolicy,
  observeAuditFields,
  type McpToolCall,
  type McpPolicy,
} from './action-gate-mcp';

function policy(overrides: Partial<McpPolicy> = {}): McpPolicy {
  return {
    serverName: 'test-server',
    failClosed: true,
    allowedTools: new Set(['read_file', 'list_files', 'search']),
    blockedTools: new Set(['delete_all', 'drop_table']),
    blockedArgPatterns: new Map([
      ['read_file', [/\/etc\/shadow/, /\.env/]],
      ['*', [/password.*admin/i]],
    ]),
    ...overrides,
  };
}

function call(overrides: Partial<McpToolCall> = {}): McpToolCall {
  return {
    kind: 'mcp-tool-call',
    toolName: 'read_file',
    arguments: { path: '/home/tim/notes.md' },
    serverName: 'test-server',
    ...overrides,
  };
}

describe('evaluateMcp', () => {
  describe('happy path', () => {
    it('allows a tool in the allowlist', () => {
      const v = evaluateMcp(call(), policy());
      expect(v.decision).toBe('allow');
    });

    it('allows different allowed tools', () => {
      for (const toolName of ['read_file', 'list_files', 'search']) {
        const v = evaluateMcp(call({ toolName }), policy());
        expect(v.decision).toBe('allow');
      }
    });
  });

  describe('blocked tools', () => {
    it('denies a blocked tool', () => {
      const v = evaluateMcp(call({ toolName: 'delete_all' }), policy());
      expect(v.decision).toBe('deny');
      expect(v.rule).toBe('tool-blocked');
    });

    it('denies blocked tool even in open mode', () => {
      const v = evaluateMcp(
        call({ toolName: 'drop_table' }),
        policy({ failClosed: false }),
      );
      expect(v.decision).toBe('deny');
      expect(v.rule).toBe('tool-blocked');
    });
  });

  describe('blocked argument patterns', () => {
    it('denies tool-specific arg pattern', () => {
      const v = evaluateMcp(
        call({ arguments: { path: '/etc/shadow' } }),
        policy(),
      );
      expect(v.decision).toBe('deny');
      expect(v.rule).toBe('blocked-arg-pattern');
    });

    it('denies .env file access', () => {
      const v = evaluateMcp(
        call({ arguments: { path: '/app/.env' } }),
        policy(),
      );
      expect(v.decision).toBe('deny');
      expect(v.rule).toBe('blocked-arg-pattern');
    });

    it('denies wildcard pattern across all tools', () => {
      const v = evaluateMcp(
        call({
          toolName: 'search',
          arguments: { query: 'password admin credentials' },
        }),
        policy(),
      );
      expect(v.decision).toBe('deny');
      expect(v.rule).toBe('blocked-arg-pattern');
    });

    it('allows clean arguments', () => {
      const v = evaluateMcp(
        call({ arguments: { path: '/home/tim/readme.md' } }),
        policy(),
      );
      expect(v.decision).toBe('allow');
    });
  });

  describe('fail-closed mode', () => {
    it('denies unknown tool when fail_closed is true', () => {
      const v = evaluateMcp(
        call({ toolName: 'unknown_tool' }),
        policy(),
      );
      expect(v.decision).toBe('deny');
      expect(v.rule).toBe('tool-not-in-allowlist');
    });

    it('allows unknown tool when fail_closed is false', () => {
      const v = evaluateMcp(
        call({ toolName: 'unknown_tool' }),
        policy({ failClosed: false }),
      );
      expect(v.decision).toBe('allow');
    });
  });

  describe('first-deny-wins ordering', () => {
    it('reports blocked-tool before arg pattern check', () => {
      const v = evaluateMcp(
        call({
          toolName: 'delete_all',
          arguments: { path: '/etc/shadow' },
        }),
        policy(),
      );
      expect(v.rule).toBe('tool-blocked');
    });

    it('reports blocked-arg-pattern before allowlist check', () => {
      const v = evaluateMcp(
        call({
          toolName: 'read_file',
          arguments: { path: '/etc/shadow' },
        }),
        policy(),
      );
      expect(v.rule).toBe('blocked-arg-pattern');
    });
  });
});

describe('loadMcpPolicy', () => {
  it('loads a valid policy', () => {
    const p = loadMcpPolicy({
      version: 1,
      adapter: 'mcp',
      server_name: 'filesystem',
      fail_closed: true,
      allowed_tools: ['read_file', 'list_files'],
      blocked_tools: ['delete_file'],
      blocked_arg_patterns: {
        read_file: ['\\.env', '/etc/shadow'],
        '*': ['password'],
      },
    });
    expect(p.serverName).toBe('filesystem');
    expect(p.failClosed).toBe(true);
    expect(p.allowedTools).toEqual(new Set(['read_file', 'list_files']));
    expect(p.blockedTools).toEqual(new Set(['delete_file']));
    expect(p.blockedArgPatterns.get('read_file')).toHaveLength(2);
    expect(p.blockedArgPatterns.get('*')).toHaveLength(1);
  });

  it('defaults fail_closed to true', () => {
    const p = loadMcpPolicy({
      version: 1,
      adapter: 'mcp',
      server_name: 'test',
    });
    expect(p.failClosed).toBe(true);
  });

  it('throws on wrong version', () => {
    expect(() =>
      loadMcpPolicy({ version: 2, adapter: 'mcp', server_name: 'x' }),
    ).toThrow('unsupported policy version');
  });

  it('throws on missing server_name', () => {
    expect(() =>
      loadMcpPolicy({ version: 1, adapter: 'mcp', server_name: '' }),
    ).toThrow('missing required field');
  });

  it('defaults network_tools to an empty set when absent', () => {
    const p = loadMcpPolicy({
      version: 1,
      adapter: 'mcp',
      server_name: 'test',
    });
    expect(p.networkTools).toEqual(new Set());
  });

  it('parses network_tools from yaml', () => {
    const p = loadMcpPolicy({
      version: 1,
      adapter: 'mcp',
      server_name: 'test',
      network_tools: ['web_fetch', 'search'],
    });
    expect(p.networkTools).toEqual(new Set(['web_fetch', 'search']));
  });
});

// OL-301 P1-lite: which tools are network-enabled (gates escalation).
describe('isNetworkEnabledTool', () => {
  it('returns false when networkTools is absent', () => {
    expect(isNetworkEnabledTool('web_fetch', policy({ networkTools: undefined }))).toBe(false);
  });

  it('returns false when networkTools is empty', () => {
    expect(isNetworkEnabledTool('web_fetch', policy({ networkTools: new Set() }))).toBe(false);
  });

  it('returns true for an explicitly declared tool name', () => {
    expect(
      isNetworkEnabledTool('web_fetch', policy({ networkTools: new Set(['web_fetch']) })),
    ).toBe(true);
  });

  it('returns false for a tool not in the declared set', () => {
    expect(
      isNetworkEnabledTool('read_file', policy({ networkTools: new Set(['web_fetch']) })),
    ).toBe(false);
  });

  it('returns true for any tool when "*" is declared', () => {
    expect(
      isNetworkEnabledTool('anything', policy({ networkTools: new Set(['*']) })),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// OL-710 gap 3: observe mode
// ---------------------------------------------------------------------------

describe('policy mode (OL-710 gap 3)', () => {
  it('enforce (default): deny verdict is not forwarded', () => {
    const v = evaluateMcp(call({ toolName: 'delete_all' }), policy());
    expect(applyPolicyMode(v, policy())).toEqual({ forward: false, observed: false, would: 'deny' });
  });

  it('observe: deny verdict is forwarded and marked observed', () => {
    const p = policy({ mode: 'observe' });
    const v = evaluateMcp(call({ toolName: 'delete_all' }), p);
    expect(v.decision).toBe('deny');
    expect(applyPolicyMode(v, p)).toEqual({ forward: true, observed: true, would: 'deny' });
  });

  it('observe: allow verdict is forwarded, not marked observed', () => {
    const p = policy({ mode: 'observe' });
    const v = evaluateMcp(call(), p);
    expect(applyPolicyMode(v, p)).toEqual({ forward: true, observed: false });
  });

  it('observe: consent-basis hold reports would-ask', () => {
    const p = policy({
      mode: 'observe',
      allowedTools: new Set(['send_email']),
      consentBasis: { enabled: true, tools: new Set(['send_email']), fields: {} },
    });
    const v = evaluateMcp(call({ toolName: 'send_email', arguments: {} }), p);
    expect(v.askOwner).toBe(true);
    expect(applyPolicyMode(v, p)).toEqual({ forward: true, observed: true, would: 'ask' });
  });

  it('observe audit fields: warn decision, observe: rule prefix, truncated args', () => {
    const p = policy({ mode: 'observe' });
    const c = call({ toolName: 'delete_all', arguments: { x: 'y'.repeat(500) } });
    const v = evaluateMcp(c, p);
    const f = observeAuditFields(c, v, applyPolicyMode(v, p), './p.yaml');
    expect(f.adapter).toBe('mcp');
    expect(f.decision).toBe('warn');
    expect(f.rule).toBe('observe:tool-blocked');
    expect(f.reason).toMatch(/^would-deny: /);
    expect(f.action_summary.length).toBeLessThanOrEqual('delete_all '.length + 200);
    expect(f.policy_file).toBe('./p.yaml');
  });

  it('loadMcpPolicy: mode defaults to enforce, accepts observe, rejects junk', () => {
    const base = { version: 1, adapter: 'mcp' as const, server_name: 's' };
    expect(loadMcpPolicy(base).mode).toBe('enforce');
    expect(loadMcpPolicy({ ...base, mode: 'observe' }).mode).toBe('observe');
    expect(() => loadMcpPolicy({ ...base, mode: 'shadow' as never })).toThrow(/unsupported policy mode/);
  });
});
