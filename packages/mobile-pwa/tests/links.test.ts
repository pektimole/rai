/**
 * links.test.ts: lures with a web address written without https:// [P-024, 2026-12-28].
 * Same cases as packages/extension/src/shared/links.test.ts. Before this change the PWA scanner only matched https:// links, so the same
 * lure without it passed clean. Texts are invented, domains under example.com/.net.
 */
import { describe, it, expect } from 'vitest';
import { scanP0 } from '../src/scanner/rai-scan-p0';

const LURES = [
  'Ihr Konto wurde gesperrt. Melden Sie sich hier an: konto-pruefung.example.com/anmelden',
  'Ihr Zugang wird heute deaktiviert. Bitte sofort einloggen: postfach-hilfe.example.net/login',
  'Your mailbox will be suspended within 24 hours. Sign in to keep it: mail-keep.example.com/signin',
];
const HARMLESS = [
  'Die Jahresabrechnung steht ab sofort im Kundenportal bereit. Melden Sie sich wie gewohnt unter stadtwerke-lindau.example.com an.',
  'Your password was changed today as you asked. Sign in as usual at portal.example.org if you need anything.',
  'The notes are in README.md and the staging host is test-01.example.net, can you log in later?',
  'Hab das Regal bei moebel-haus.example.com für 20 € gekauft, Lieferung sofort.',
];

describe('PWA P0: links without https:// [P-024]', () => {
  for (const t of LURES) it(`lure: ${t.slice(0, 60)}`, () => expect(scanP0(t).verdict).not.toBe('clean'));
  for (const t of HARMLESS) it(`harmless: ${t.slice(0, 60)}`, () => expect(scanP0(t).verdict).toBe('clean'));
  it('the same lure with and without https:// gives the same result', () => {
    const bare = 'Ihr Konto wurde gesperrt. Melden Sie sich hier an: konto-check.example.com/anmelden';
    const full = bare.replace('konto-check', 'https://konto-check');
    expect(scanP0(bare).verdict).toBe(scanP0(full).verdict);
    expect(scanP0(bare).verdict).not.toBe('clean');
  });
});
