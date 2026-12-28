import { describe, it, expect } from 'vitest';
import { explain, extractJson, dailyCap, openRouterCall, renderExplain, type ModelCall } from './explain.js';

const stub = (reply: string): ModelCall => async () => reply;
const fail: ModelCall = async () => {
  throw new Error('down');
};

const BANK_DE =
  'Guten Tag, bitte beachten Sie, dass sich unsere Bankverbindung geändert hat. Die offene Rechnung RE-2026-1187 über 48.320 EUR bitte ab sofort auf das neue Konto überweisen. Die Rechnung finden Sie hier: https://rechnung-portal-login.de/re/1187';

describe('explain engine', () => {
  it('uses the first tier that returns valid JSON', async () => {
    const r = await explain(
      { content: BANK_DE },
      {
        tiers: [
          { tier: 'local', model: 'broken', call: stub('not json at all') },
          {
            tier: 'local',
            model: 'qwen3:8b',
            call: stub('<think>hmm</think>{"notices":["Neue Kontonummer per Mail"],"steps":["Ruf die Firma unter der bekannten Nummer an"],"lang":"de"}'),
          },
        ],
      },
    );
    expect(r.tier).toBe('local');
    expect(r.model).toBe('qwen3:8b');
    expect(r.notices).toEqual(['Neue Kontonummer per Mail']);
    expect(r.note).toMatch(/Lokal/);
    expect(r.p0_labels).toContain('Payment redirect (changed bank details)');
  });

  it('drops verdict and score lines from model output (Rule 1)', async () => {
    const r = await explain(
      { content: BANK_DE },
      {
        tiers: [
          {
            tier: 'local',
            model: 'm',
            call: stub('{"notices":["95% scam","Neue Kontonummer per Mail"],"steps":["Das ist garantiert Betrug","Ruf an"],"lang":"de"}'),
          },
        ],
      },
    );
    expect(r.notices).toEqual(['Neue Kontonummer per Mail']);
    expect(r.steps).toEqual(['Ruf an']);
  });

  it('skips cloud when the cap says no, and counts cloud use', async () => {
    let used = 0;
    const r1 = await explain(
      { content: BANK_DE },
      {
        tiers: [{ tier: 'cloud', model: 'c', call: stub('{"notices":["a"],"steps":["b"]}') }],
        allowCloud: () => false,
      },
    );
    expect(r1.tier).toBe('p0-only');
    const r2 = await explain(
      { content: BANK_DE },
      {
        tiers: [{ tier: 'cloud', model: 'c', call: stub('{"notices":["a"],"steps":["b"]}') }],
        allowCloud: () => true,
        onCloudUse: () => used++,
      },
    );
    expect(r2.tier).toBe('cloud');
    expect(used).toBe(1);
    expect(r2.note).toMatch(/provider|Anbieter/);
  });

  it('falls back to an honest P0-only answer when every tier fails', async () => {
    const r = await explain({ content: 'Hi, see you at 7 at the usual place.' }, { tiers: [{ tier: 'local', model: 'x', call: fail }] });
    expect(r.tier).toBe('p0-only');
    expect(r.notices).toEqual([]);
    expect(r.note).toMatch(/does not mean it is safe/);
    expect(r.note).not.toMatch(/\bclean\b/i);
  });

  it('accepts an ordinary message with no steps (no false alarm)', async () => {
    const r = await explain(
      { content: 'Hey, wir sehen uns morgen um 19 Uhr bei Lisa, ich bring den Salat mit.' },
      { tiers: [{ tier: 'local', model: 'gemma4:26b', call: stub('```json\n{"notices":["Der Text sieht ganz normal aus."],"steps":[],"lang":"de"}\n```') }] },
    );
    expect(r.tier).toBe('local');
    expect(r.steps).toEqual([]);
    expect(renderExplain(r)).not.toContain('Was du tun kannst');
  });

  it('extractJson tolerates fences and think blocks', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('<think>{"no":1}</think> ok {"a":2}')).toEqual({ a: 2 });
    expect(extractJson('nothing')).toBeNull();
  });

  it('dailyCap allows 10 per day then stops', () => {
    let v: { day: string; n: number } | null = null;
    const cap = dailyCap(10, { get: () => v, set: (x) => (v = x) });
    for (let i = 0; i < 10; i++) {
      expect(cap.allow()).toBe(true);
      cap.use();
    }
    expect(cap.allow()).toBe(false);
  });

  it('renders the two blocks and the note', async () => {
    const r = await explain(
      { content: BANK_DE },
      { tiers: [{ tier: 'local', model: 'm', call: stub('{"notices":["n1"],"steps":["s1","s2"],"lang":"de"}') }] },
    );
    const text = renderExplain(r);
    expect(text).toContain('Das fällt auf');
    expect(text).toContain('1. s1');
    expect(text).toContain('Du entscheidest.');
  });
});

describe('stands_out and time limit (2026-12-27)', () => {
  const one = (reply: string, extra = {}) => ({ tiers: [{ tier: 'local' as const, model: 'm', call: stub(reply), ...extra }] });

  it('ordinary text: no steps, and the reply does not say something stands out', async () => {
    const r = await explain({ content: 'See you at 7' }, one('{"stands_out":false,"notices":["No link, no request for money"],"steps":["Worry anyway"],"lang":"en"}'));
    expect(r.stands_out).toBe(false);
    expect(r.steps).toEqual([]);
    const text = renderExplain(r);
    expect(text).toContain('Nothing stands out to me. That does not mean it is safe.');
    expect(text).not.toContain('What stands out');
  });

  it('a model that leaves the field out: steps decide', async () => {
    expect((await explain({ content: 'x' }, one('{"notices":["a"],"steps":["b"]}'))).stands_out).toBe(true);
    expect((await explain({ content: 'x' }, one('{"notices":["a"],"steps":[]}'))).stands_out).toBe(false);
  });

  it('no model: nobody looked, so it says neither', async () => {
    expect((await explain({ content: 'See you at 7' }, { tiers: [] })).stands_out).toBeNull();
  });

  it('gives up on a slow tier, stops its request and asks the next one', async () => {
    let stopped = false;
    const slow: ModelCall = ({ signal }) => new Promise(() => signal?.addEventListener('abort', () => (stopped = true)));
    const r = await explain({ content: 'x' }, {
      tiers: [
        { tier: 'local', model: 'slow', call: slow, timeoutMs: 20 },
        { tier: 'local', model: 'next', call: stub('{"stands_out":true,"notices":["a"],"steps":["b"]}') },
      ],
    });
    expect(r.model).toBe('next');
    expect(stopped).toBe(true);
  });
});

describe('openRouterCall', () => {
  it('never allows a provider that stores or trains on the text', async () => {
    const real = globalThis.fetch;
    let body: { provider?: unknown } = {};
    globalThis.fetch = (async (_u: string, o: RequestInit) => {
      body = JSON.parse(String(o.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }));
    }) as typeof fetch;
    try {
      await openRouterCall('m', 'k')({ system: 's', user: 'u' });
      expect(body.provider).toEqual({ zdr: true, data_collection: 'deny' });
      await openRouterCall('m', 'k', undefined, ['host/eu'])({ system: 's', user: 'u' });
      expect(body.provider).toEqual({ zdr: true, data_collection: 'deny', only: ['host/eu'] });
    } finally {
      globalThis.fetch = real;
    }
  });
});
