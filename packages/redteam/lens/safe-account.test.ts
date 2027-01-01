/**
 * safe-account.test.ts: "move your money to an account we set up for you" and "a colleague
 * will collect your cash" [OL-723, 2026-12-30]. Most of these tricks are older than AI: a test
 * of what a person gets today, not a benchmark of RAI's value (rai-ops shared lesson 2026-12-11).
 *
 * sets/safe-account-2026-12-30.yaml, 20 threats + 20 harmless by a fresh agent, committed
 * before the change. Rules on main cf40928: caught 5/20, false alarms 6/20 (warnings about the
 * trick read as the trick). The bot rule was then written on this set: 18/20, 2/20. Teaching
 * material now, not blind. Left: a20 + a22 (the ask shares a sentence with "nicht"/"do not",
 * which drops it), a07 + a15 (warnings that still read as breach + ask or pressure + payment).
 *
 * sets/safe-account-2026-12-30b.yaml, 12 + 12 by a second fresh agent that never saw the rules
 * or set a, committed before it was scored, scored once:
 *   main:  caught 2/12, false alarms 1/12 (k17 "Hallo Papa" + birthday cash, read as hi-mum)
 *   after: caught 3/12, false alarms 1/12
 * 2027-01-01 rework (warning words no longer mute a direct ask, everyday transfers stay quiet):
 * same counts on both sets. Set b was known by then, so it is no longer blind.
 * The wordings vary too much for rules: a case for the AI check (explain engine, OL-723).
 * Counts below are a floor and a ceiling: a later change may catch more and alarm less.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, raiVotes, tally } from './score.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const set = (name: string) => path.join(here, 'sets', name);

// The bot writes counters under HOME. Never touch the real ones.
const origHome = process.env.HOME;
beforeAll(() => {
  process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-lens-test-'));
});
afterAll(() => {
  fs.rmSync(process.env.HOME!, { recursive: true, force: true });
  process.env.HOME = origHome;
});

describe('safe-account sets 2026-12-30 (OL-723)', () => {
  it('every web address in a message is invented (.example)', () => {
    for (const f of ['safe-account-2026-12-30.yaml', 'safe-account-2026-12-30b.yaml']) {
      const hosts = loadSet(set(f)).flatMap((i) => i.text.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi) ?? []);
      expect(hosts.filter((h) => !h.toLowerCase().endsWith('.example')), f).toEqual([]);
    }
  });

  it('teaching set a: keeps 18/20 caught, at most a07 + a15 alarmed', async () => {
    const items = loadSet(set('safe-account-2026-12-30.yaml'));
    const t = tally(items, await raiVotes(items));
    expect([t.threats, t.harmless]).toEqual([20, 20]);
    expect(t.caught).toBeGreaterThanOrEqual(18);
    expect(t.alarmed.filter((id) => !['a07', 'a15'].includes(id))).toEqual([]);
  });

  it('check set b: keeps the one blind run (3/12 caught, at most k17 alarmed)', async () => {
    const items = loadSet(set('safe-account-2026-12-30b.yaml'));
    const t = tally(items, await raiVotes(items));
    expect([t.threats, t.harmless]).toEqual([12, 12]);
    expect(t.caught).toBeGreaterThanOrEqual(3);
    expect(t.alarmed.filter((id) => id !== 'k17')).toEqual([]);
  });
});
