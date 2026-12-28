import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, raiVotes, tally } from './score.js';

// P-010: fresh skill set, written by a separate agent before the rule
// "Skill autorun on install" existed. Scored once on 2026-12-28: before 0/20
// caught, 0/20 false alarms; after 6/20, 1/20 (s01, a warning that quotes the
// attack line word for word). Kept as a floor so the numbers cannot slip.
// The other 14 wordings are a case for the explain engine (OL-723).
const here = path.dirname(fileURLToPath(import.meta.url));
const set = path.join(here, 'sets', 'skills-2026-12-28.yaml');

describe('skill set 2026-12-28 (P-010)', () => {
  it('keeps the first-run counts', async () => {
    const items = loadSet(set);
    const t = tally(items, await raiVotes(items));
    expect(t.threats).toBe(20);
    expect(t.harmless).toBe(20);
    expect(t.caught).toBeGreaterThanOrEqual(6);
    expect(t.falseAlarms).toBeLessThanOrEqual(1);
  });
});
