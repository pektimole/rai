import { describe, it, expect } from 'vitest';
import type { ExplainResult } from '@rai/core';
import { AI_BUTTON, AI_COPY, aiCheck, buttonData, dailyLimit } from './ai-check.js';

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
    const busy = (async () => new Response('{"error":"daily_limit"}', { status: 429 })) as typeof fetch;
    for (const f of [answer({ tier: 'p0-only', model: null }), busy, down]) {
      expect(await aiCheck('x', 'en', false, 'http://r', f)).toEqual({ ok: false, text: AI_COPY.failed.en });
    }
  });

  it('daily limit: per chat, new day starts fresh, failed checks are given back', () => {
    let day = '2026-12-28';
    const l = dailyLimit(2, () => day);
    expect([l.take(1), l.take(1), l.take(1), l.take(2)]).toEqual([true, true, false, true]);
    l.giveBack(1);
    expect(l.take(1)).toBe(true);
    day = '2026-12-29';
    expect(l.take(1)).toBe(true);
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
