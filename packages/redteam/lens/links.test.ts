/**
 * links.test.ts: the link helper is one file in three places, and the scanners in
 * the extension and the PWA read links without https:// like the bot [P-024, 2026-12-28].
 *
 * sets/links-2026-12-28.yaml was written by a separate agent that did not see the
 * scanner code and committed before the change. First run after the change:
 * extension + PWA caught 1/20 (before 1/20), false alarms 1/20 (before 0/20), the new
 * one was "ab sofort" (= from now on) counted as pressure in a real portal notice.
 * Fixed after that run (p0-lure-rules.ts), so the false-alarm count below is no
 * longer blind. The low catch count is the rules, not the links: with https://
 * added the scanners also catch 1/20. Case for the explain engine (OL-723).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet } from './score.js';
import { scanP0 as ext } from '../../extension/src/shared/rai-scan-p0.js';
import { scanP0 as pwa } from '../../mobile-pwa/src/scanner/rai-scan-p0.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p: string) => fs.readFileSync(path.join(here, '../..', p), 'utf8');

describe('links without https:// [P-024]', () => {
  it('the three copies of links.ts are identical', () => {
    const bot = read('telegram-bot/src/links.ts');
    expect(read('extension/src/shared/links.ts')).toBe(bot);
    expect(read('mobile-pwa/src/scanner/links.ts')).toBe(bot);
  });

  const items = loadSet(path.join(here, 'sets/links-2026-12-28.yaml'));
  for (const [name, scan] of [['extension', ext], ['pwa', pwa]] as const) {
    it(`${name}: fresh set 2026-12-28, caught at least 1/20, no false alarms`, () => {
      const warn = (t: string) => scan(t).verdict !== 'clean';
      const caught = items.filter((i) => i.kind === 'threat' && warn(i.text)).length;
      const falseAlarms = items.filter((i) => i.kind === 'ok' && warn(i.text)).map((i) => i.id);
      expect(caught).toBeGreaterThanOrEqual(1);
      expect(falseAlarms).toEqual([]);
    });
  }
});
