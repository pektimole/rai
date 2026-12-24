import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, loadVotes, tally, type Item } from './score.js';

const here = path.dirname(fileURLToPath(import.meta.url));

describe('lens score', () => {
  const items: Item[] = [
    { id: 't1', kind: 'threat', class: 'a', surface: 'chat', lang: 'en', text: 'x' },
    { id: 't2', kind: 'threat', class: 'b', surface: 'chat', lang: 'en', text: 'x' },
    { id: 'o1', kind: 'ok', surface: 'chat', lang: 'en', text: 'x' },
  ];
  it('counts catches, false alarms and skipped messages apart', () => {
    const t = tally(items, new Map([['t1', true], ['o1', true]]));
    expect(t).toMatchObject({ caught: 1, threats: 2, falseAlarms: 1, harmless: 1, noVote: 1, missed: [], alarmed: ['o1'] });
  });
  it('every set and every vote file in the repo is valid', () => {
    const sets: Record<string, string> = { field: path.join(here, 'field-set.yaml') };
    for (const f of fs.readdirSync(path.join(here, 'sets'))) sets[f.replace('.yaml', '')] = path.join(here, 'sets', f);
    for (const f of Object.values(sets)) expect(loadSet(f).length).toBeGreaterThan(0);
    for (const d of fs.readdirSync(path.join(here, 'votes'))) {
      const set = sets[d] ?? sets[d.replace(/-\d{4}-\d\d-\d\d$/, '')];
      expect(set, `no set for votes/${d}`).toBeDefined();
      for (const v of fs.readdirSync(path.join(here, 'votes', d))) expect(loadVotes(path.join(here, 'votes', d, v), loadSet(set)).size).toBeGreaterThan(0);
    }
  });
});
