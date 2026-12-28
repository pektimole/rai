import { describe, it, expect } from 'vitest';
import type { ExplainResult } from '@rai/core';
import { AI_BUTTON, AI_COPY, DAILY_FREE, DAILY_TRIES, aiCheck, aiGate, buttonData } from './ai-check.js';

const answer = (x: Partial<ExplainResult>): typeof fetch =>
  (async () => new Response(JSON.stringify({ stands_out: true, notices: ['New account number'], steps: ['Call them on a number you have'], lang: 'en', tier: 'cloud', model: 'm', p0_labels: [], note: 'x', ...x }))) as typeof fetch;

describe('AI check button', () => {
  it('sends only the text to the relay', async () => {
    let seen: { url: string; body: string } | undefined;
    const spy = (async (url: string, o: RequestInit) => {
      seen = { url, body: String(o.body) };
      return answer({})('');
    }) as unknown as typeof fetch;
    await aiCheck('Pay now', 'en', false, 'http://127.0.0.1:8787/', spy);
    expect(seen).toEqual({ url: 'http://127.0.0.1:8787/explain', body: '{"text":"Pay now"}' });
  });

  it('shows what stands out, the steps and where it was checked', async () => {
    const r = await aiCheck('x', 'en', false, 'http://r', answer({}));
    expect(r.ok).toBe(true);
    expect(r.text).toContain('What stands out\n- New account number');
    expect(r.text).toContain('1. Call them on a number you have');
    expect(r.text).toContain('DeepSeek model, run in the EU');
    expect(r.text).toContain('You decide.');
  });

  it('ordinary text: says so without calling it safe', async () => {
    const r = await aiCheck('x', 'de', false, 'http://r', answer({ stands_out: false, steps: [], lang: 'de', notices: ['Kein Link'] }));
    expect(r.text).toContain('Mir fällt nichts auf. Das heißt nicht, dass es sicher ist.');
    expect(r.text).not.toContain(AI_COPY.disagree.de);
  });

  it('rules saw something, AI did not: both are shown', async () => {
    const r = await aiCheck('x', 'en', true, 'http://r', answer({ stands_out: false, steps: [] }));
    expect(r.text).toContain(AI_COPY.disagree.en);
  });

  it('no model, relay error or relay down: honest failure, never an AI answer', async () => {
    const down = (async () => { throw new Error('down'); }) as unknown as typeof fetch;
    const broken = (async () => new Response('{"error":"internal"}', { status: 500 })) as typeof fetch;
    for (const f of [answer({ tier: 'p0-only', model: null }), broken, down]) {
      expect(await aiCheck('x', 'en', false, 'http://r', f)).toEqual({ ok: false, text: AI_COPY.failed.en });
    }
  });

  it('used up for everyone: says that, not "did not answer"', async () => {
    const full = (async () => new Response('{"error":"daily_limit"}', { status: 429 })) as typeof fetch;
    expect(await aiCheck('x', 'de', false, 'http://r', full)).toEqual({ ok: false, text: AI_COPY.full.de });
  });

  describe('limits [P-028]', () => {
    const at = (iso: string) => Date.parse(iso);
    const setup = (o = {}) => {
      let t = at('2026-12-28T10:00:00Z');
      const g = aiGate({ now: () => t, ...o });
      const one = (chat: number, answered: boolean) => {
        t += 60_000;
        const r = g.start(chat);
        if (r === 'go') g.done(chat, answered);
        return r;
      };
      return { g, one, pass: (ms: number) => { t += ms; }, set: (iso: string) => { t = at(iso); } };
    };

    it('ten answers a day, other chats not affected, new day starts fresh', () => {
      const { one, set } = setup();
      for (let i = 0; i < DAILY_FREE; i++) expect(one(1, true)).toBe('go');
      expect(one(1, true)).toBe('limit');
      expect(one(2, true)).toBe('go');
      set('2026-12-29T00:01:00Z');
      expect(one(1, true)).toBe('go');
    });

    it('failed checks cost no free check, but a chat cannot fail forever', () => {
      const { one } = setup();
      expect(one(1, false)).toBe('go');
      for (let i = 0; i < DAILY_FREE; i++) expect(one(1, true)).toBe('go');
      expect(one(1, true)).toBe('limit');
      let went = 0;
      for (let i = 0; i < 500; i++) if (one(3, false) === 'go') went++;
      expect(went).toBe(DAILY_TRIES);
    });

    it('one check at a time per chat, then a short pause', () => {
      const { g, pass } = setup({ pauseMs: 10_000 });
      expect(g.start(1)).toBe('go');
      expect(g.start(1)).toBe('busy');
      g.done(1, true);
      pass(9_999);
      expect(g.start(1)).toBe('busy');
      pass(1);
      expect(g.start(1)).toBe('go');
    });

    it('many chats at once: only a few run, places come back exactly once', () => {
      const { g } = setup({ maxRunning: 2 });
      expect([g.start(1), g.start(2), g.start(3)]).toEqual(['go', 'go', 'full']);
      g.done(1, false);
      g.done(1, false);
      expect([g.start(3), g.start(4)]).toEqual(['go', 'full']);
    });

    it('a check that runs over midnight keeps its lock and frees its place', () => {
      const { g, set, pass } = setup({ maxRunning: 1 });
      set('2026-12-28T23:59:59Z');
      expect(g.start(1)).toBe('go');
      pass(2_000);
      expect([g.start(1), g.start(2)]).toEqual(['busy', 'full']);
      g.done(1, true);
      expect(g.start(2)).toBe('go');
    });
  });

  it('button carries one bit and no text', () => {
    expect(buttonData(true)).toBe('ai:1');
    expect('ai:0').toMatch(AI_BUTTON);
    expect('ai:2').not.toMatch(AI_BUTTON);
  });

  it('copy: no emojis, no dashes as punctuation, consent line names where the text goes', () => {
    for (const c of Object.values(AI_COPY)) for (const t of Object.values(c)) {
      expect(t).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(t).not.toMatch(/[\u2013\u2014]/);
    }
    for (const t of Object.values(AI_COPY.offer)) expect(t).toMatch(/DeepSeek.*EU.*Doubleword.*OpenRouter.*DeepSeek/);
  });
});
