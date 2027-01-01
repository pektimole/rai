import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import { explain, extractJson, readAnswer, relaxJson, dailyCap, openRouterCall, renderExplain, type ModelCall } from './explain.js';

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
    expect((await explain({ content: 'x' }, one('{"notices":["a"],"steps":[]}'))).stands_out).toBeNull();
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

describe('answers a little off shape are read, not thrown away (2026-12-29)', () => {
  const one = async (reply: string, content = BANK_DE) =>
    explain({ content }, { tiers: [{ tier: 'cloud', model: 'm', call: stub(reply) }] });

  it('stands_out as a string', async () => {
    const r = await one('{"stands_out": "true", "notices": ["Neue Kontonummer"], "steps": ["Ruf an"], "lang": "de"}');
    expect(r.tier).toBe('cloud');
    expect(r.stands_out).toBe(true);
    const q = await one('{"stands_out": "false", "notices": ["Eine Terminerinnerung"], "steps": [], "lang": "de"}');
    expect(q.stands_out).toBe(false);
  });

  it('a missing or unreadable rating without steps is unknown, never "nothing stands out"', async () => {
    const warning = 'The sender asks you to move money today.';
    for (const rating of ['"stands_out":"high",', '"stands_out":null,', '"stands_out":2,', '']) {
      const r = await one(`{${rating}"notices":["${warning}"],"steps":[],"lang":"en"}`);
      expect(r.tier).toBe('cloud');
      expect(r.stands_out).toBeNull();
      const shown = renderExplain(r);
      expect(shown).toContain(warning);
      expect(shown).toContain('What I saw');
      expect(shown).not.toMatch(/Nothing stands out|What stands out/);
    }
    // Steps still mean something stands out; a readable "false" still means it does not.
    expect((await one('{"stands_out":"high","notices":["a"],"steps":["b"]}')).stands_out).toBe(true);
    expect((await one('{"stands_out":"no","notices":["a"],"steps":[]}')).stands_out).toBe(false);
  });

  it('one notice as a plain string, missing steps, too many lines', async () => {
    expect(readAnswer({ notices: 'A work note' })).toEqual({ stands_out: undefined, notices: ['A work note'], steps: [], lang: undefined });
    const many = readAnswer({ stands_out: true, notices: ['a', 'b', 'c', 'd', 'e'], steps: ['1', '2', '3', '4'] });
    expect(many?.notices).toHaveLength(4);
    expect(many?.steps).toHaveLength(3);
  });

  it('lang as a name or a locale, unknown lang falls back', async () => {
    expect(readAnswer({ notices: ['x'], lang: 'Spanish' })?.lang).toBe('es');
    expect(readAnswer({ notices: ['x'], lang: 'de-DE' })?.lang).toBe('de');
    expect(readAnswer({ notices: ['x'], lang: 'fr' })?.lang).toBeUndefined();
  });

  it('still refuses what is no answer', () => {
    expect(readAnswer(null)).toBeNull();
    expect(readAnswer([{ notices: ['x'] }])).toBeNull();
    expect(readAnswer({ notices: [] })).toBeNull();
    expect(readAnswer({ notices: ['', '  '] })).toBeNull();
    expect(readAnswer({ notices: [1, 2] })).toBeNull();
    expect(readAnswer({ notices: ['x'], steps: { a: 1 } })).toBeNull();
    expect(extractJson('Nothing stands out here, this is a birthday wish.')).toBeNull();
  });

  it('trailing commas, Python quotes and booleans', () => {
    expect(extractJson('{"notices": ["a",], "steps": [],}')).toEqual({ notices: ['a'], steps: [] });
    expect(extractJson(`{'stands_out': True, 'notices': ['It\\'s from a "new" number'], 'steps': [], 'x': None}`)).toEqual({
      stands_out: true,
      notices: [`It's from a "new" number`],
      steps: [],
      x: null,
    });
  });

  it('a reply cut off mid-way keeps only what was finished', () => {
    expect(extractJson('{"stands_out": true, "notices": ["New bank details.", "You are told not to ca')).toEqual({
      stands_out: true,
      notices: ['New bank details.'],
    });
    expect(extractJson('{"stands_out": true, "notices": ["a"], "ste')).toEqual({ stands_out: true, notices: ['a'] });
    expect(extractJson('{"stands_out": true, "notices": ["a"], "steps":')).toEqual({ stands_out: true, notices: ['a'] });
    expect(relaxJson('{"notices": [')).toBe('{"notices": []}');
  });

  it('an escape JSON does not know', () => {
    expect(extractJson('{"stands\\_out": true, "notices": ["a\\nb"]}')).toEqual({ stands_out: true, notices: ['a\nb'] });
  });

  it('prose after the JSON that has braces of its own', () => {
    expect(extractJson('{"notices": ["a"], "steps": []}\nNote: fields are {stands_out, notices}.')).toEqual({ notices: ['a'], steps: [] });
  });

  it('Rule 1 cleaning still applies to leniently read answers', async () => {
    const r = await one(`{'stands_out': True, 'notices': ['95% scam', 'Neue Kontonummer'], 'steps': ['Ruf an'],}`);
    expect(r.notices).toEqual(['Neue Kontonummer']);
  });

  // Raw replies written by a separate agent before this change, in the shapes it
  // expected from small models (fixtures/explain-replies-2026-12-29.json). Before: 15 of
  // 20 warnings reached the person, 5 were lost; 3 of 20 ordinary answers lost.
  const set = JSON.parse(fs.readFileSync(new URL('./fixtures/explain-replies-2026-12-29.json', import.meta.url), 'utf8')) as Array<{
    id: string;
    meant: 'warn' | 'ordinary';
    message: string;
    reply: string;
  }>;
  it('reply set 2026-12-29: every warning reaches the person, no ordinary answer turns into one', async () => {
    const lost: string[] = [];
    const wrong: string[] = [];
    for (const e of set) {
      const r = await one(e.reply, e.message);
      if (r.tier === 'p0-only') lost.push(e.id);
      else if (r.stands_out !== (e.meant === 'warn')) wrong.push(e.id);
    }
    expect(wrong).toEqual([]);
    // r17 is plain prose with no JSON at all: nothing to read, stays "no answer".
    expect(lost).toEqual(['r17']);
  });

  // Second set by a separate agent, written after the change and run once blind:
  // before 14/20 warnings reached the person (6 lost), after 19/20; q19 ("stands\_out")
  // was fixed after that run, so this set is no longer blind.
  it('reply set 2026-12-29b: same, after the one blind run', async () => {
    const setB = JSON.parse(fs.readFileSync(new URL('./fixtures/explain-replies-2026-12-29b.json', import.meta.url), 'utf8')) as typeof set;
    const off: string[] = [];
    for (const e of setB) {
      const r = await one(e.reply, e.message);
      if (r.tier === 'p0-only' || r.stands_out !== (e.meant === 'warn')) off.push(e.id);
    }
    expect(off).toEqual([]);
  });
});
