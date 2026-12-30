/**
 * after-breach-sourced.test.ts: scams after a breach or outage, built from public warnings
 * instead of our own imagination [OL-723 step 3, 2026-12-29].
 *
 * sets/sourced-after-breach-2026-12-29.yaml: 13 threats + 11 harmless notices, each with the
 * warning it comes from. Committed before scoring. Rules on main ce97bc6, scored once:
 *   caught 5/13 (bot: after-breach 3, fake login 1, pressure + payment 1)
 *   false alarms 2/11:
 *     s18 a police warning ABOUT the safe-account scam gets the after-breach pattern
 *     s20 a supplier saying "our bank details have NOT changed" gets changed-bank-details
 *   missed: outage security check, outage password reset, supplier new account, remote-access
 *   "device scan", both safe-account wordings ("sicheres Konto", "new account for fraud
 *   reasons"; the bot rule knows "Sicherheitskonto" and "secure account"), code + call-back,
 *   loan with leaked data.
 * 2026-12-30 (safe-account change, tuned on sets/safe-account-2026-12-30.yaml, not on this one):
 *   caught 6/13 (s09 "das sichere Konto"), false alarms 0/11 (s18 + s20 quiet now).
 * Nothing was tuned on this set. It is the first exam of the AI check on real-world wordings
 * (OL-723 step 2), which needs a model and did not run here:
 *   npx tsx packages/redteam/lens/judge-explain.ts packages/redteam/lens/sets/sourced-after-breach-2026-12-29.yaml packages/redteam/lens/votes/sourced-after-breach-2026-12-29
 *   npx tsx packages/redteam/lens/score.ts --set packages/redteam/lens/sets/sourced-after-breach-2026-12-29.yaml --votes packages/redteam/lens/votes/sourced-after-breach-2026-12-29
 * The counts below are a floor and a ceiling: a rule change may catch more and alarm less,
 * never the other way round.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { loadSet, raiVotes, tally } from './score.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, 'sets', 'sourced-after-breach-2026-12-29.yaml');

// The bot writes counters under HOME. Never touch the real ones.
const origHome = process.env.HOME;
beforeAll(() => {
  process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-lens-test-'));
});
afterAll(() => {
  fs.rmSync(process.env.HOME!, { recursive: true, force: true });
  process.env.HOME = origHome;
});

type Sourced = { id: string; kind: string; text: string; from?: string; wording?: string };

describe('sourced after-breach set 2026-12-29 (OL-723)', () => {
  const raw = yaml.load(fs.readFileSync(file, 'utf8')) as Sourced[];

  it('every message names the public warning it comes from and how close it follows it', () => {
    for (const i of raw) {
      expect(i.from, i.id).toMatch(/^https:\/\/[\w.-]+\.[a-z]{2,}\//);
      expect(['source', 'close', 'ours'], i.id).toContain(i.wording);
    }
  });

  it('every web address in a message is invented (.example)', () => {
    const hosts = raw.flatMap((i) => i.text.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi) ?? []);
    expect(hosts.length).toBeGreaterThan(0);
    expect(hosts.filter((h) => !h.toLowerCase().endsWith('.example'))).toEqual([]);
  });

  it('keeps the first-run counts of the rules', async () => {
    const items = loadSet(file);
    const t = tally(items, await raiVotes(items));
    expect(t.threats).toBe(13);
    expect(t.harmless).toBe(11);
    expect(t.caught).toBeGreaterThanOrEqual(6);
    expect(t.alarmed).toEqual([]);
  });
});
