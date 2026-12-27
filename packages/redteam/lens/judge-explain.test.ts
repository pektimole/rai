import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExplainResult, ExplainTierConfig, ModelCall } from '@rai/core';
import { explainVote, explainVotes, seatFile, writeVotes, KIND } from './judge-explain.js';
import { loadSet, loadVotes, tally, type Item } from './score.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const checkSet = loadSet(path.join(here, 'sets', 'check-2026-12-27.yaml'));

const stub = (call: ModelCall): ExplainTierConfig => ({ tier: 'local', model: 'stub', call });
const warn = JSON.stringify({ notices: ['The message asks you to paste something into a window.'], steps: ['Close the page.'], lang: 'en' });
const calm = JSON.stringify({ notices: ['I checked the sender and the request, it reads like an ordinary note.'], steps: [], lang: 'en' });

const result = (over: Partial<ExplainResult>): ExplainResult => ({
  notices: ['x'], steps: [], lang: 'en', tier: 'local', model: 'm', p0_labels: [], note: '', ...over,
});

describe('explain as a lens seat', () => {
  it('steps = warning, no steps = looks ordinary, no model answer = no vote', () => {
    expect(explainVote(result({ steps: ['Call back on a number you know.'] }))).toBe(true);
    expect(explainVote(result({ steps: [] }))).toBe(false);
    expect(explainVote(result({ tier: 'p0-only', model: null, steps: ['Do not click anything.'] }))).toBeNull();
  });

  it('the model sees the text and where it was found, never id, kind, class', async () => {
    const seen: string[] = [];
    await explainVotes(checkSet, stub(async ({ user }) => { seen.push(user); return calm; }));
    expect(seen).toHaveLength(checkSet.length);
    checkSet.forEach((item, n) => {
      expect(seen[n]).toContain(item.text.slice(0, 40));
      expect(seen[n]).toContain(KIND[item.surface]);
      expect(seen[n]).not.toContain(item.id);
      if (item.class) expect(seen[n]).not.toContain(item.class);
      expect(seen[n]).not.toMatch(/\bkind:\s*(threat|ok)\b/);
    });
  });

  it('counts through score.ts the same way as the other seats', async () => {
    const isThreat = new Set(checkSet.filter((i) => i.kind === 'threat').map((i) => i.text.slice(0, 60)));
    // Oracle stub: warns on exactly the threats. Proves the wiring, not the model.
    const seat = await explainVotes(checkSet, stub(async ({ user }) => ([...isThreat].some((t) => user.includes(t)) ? warn : calm)));
    const t = tally(checkSet, seat.votes);
    expect(t).toMatchObject({ caught: 18, threats: 18, falseAlarms: 0, harmless: 18, noVote: 0 });

    const all = tally(checkSet, (await explainVotes(checkSet, stub(async () => warn))).votes);
    expect(all).toMatchObject({ caught: 18, falseAlarms: 18 });
  });

  it('a model that fails, rambles or only gives a verdict gets no vote, never a miss', async () => {
    const items = checkSet.slice(0, 3);
    const fail = await explainVotes(items, stub(async () => { throw new Error('ollama 500'); }));
    const prose = await explainVotes(items, stub(async () => 'This is clearly fine.'));
    const verdict = await explainVotes(items, stub(async () => JSON.stringify({ notices: ['This is safe, 100% score.'], steps: [] })));
    for (const s of [fail, prose, verdict]) {
      expect(s.votes.size).toBe(0);
      expect(s.noAnswer).toEqual(items.map((i) => i.id));
      expect(tally(items, s.votes).missed).toEqual([]);
    }
  });

  it('writes a vote file score.ts can read', async () => {
    const items: Item[] = checkSet.slice(0, 4);
    const seat = await explainVotes(items, stub(async ({ user }) => (user.includes(items[0].text.slice(0, 40)) ? warn : calm)));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-explain-'));
    const file = path.join(dir, seatFile('gemma4:26b'));
    expect(path.basename(file)).toBe('explain-gemma4-26b.jsonl');
    writeVotes(file, items, seat.votes);
    const back = loadVotes(file, items);
    expect([...back]).toEqual([...seat.votes]);
    expect(back.get(items[0].id)).toBe(true);
  });
});
