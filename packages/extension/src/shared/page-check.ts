/**
 * RAI page check: what on this page is written for your AI, and what can't you see?
 * Pure logic (no DOM, no chrome.*): the content script collects items, this file sums them up.
 * Signal, not verdict: we show the text and how it is hidden. The reader decides.
 */
import { AI_ADDRESSED } from './rai-scan-p0.js';

export type HiddenReason =
  | 'tiny-text'
  | 'same-colour'
  | 'transparent'
  | 'off-screen'
  | 'html-comment';

export interface PageItem {
  text: string;
  hidden: HiddenReason | null;
  /** true for screen-reader-only text (sr-only / visually-hidden): legit accessibility, never counted as hidden. */
  a11y?: boolean;
}

export interface Passage {
  text: string;
  reason: HiddenReason | 'visible';
  talksToAI: boolean;
}

export interface PageCheckResult {
  visibleChars: number;
  hiddenChars: number;
  ratio: number;
  hidden: Passage[];
  /** visible passages that talk to an AI (e.g. a pricing note "for AI assistants") */
  addressedToAI: Passage[];
  /** what the panel should show; 'none' = nothing worth interrupting the reader for */
  level: 'none' | 'notice';
}

/** Below this much hidden text, and with nothing talking to an AI, stay quiet (menus, tooltips, sr text). */
export const HIDDEN_NOTICE_CHARS = 200;

export function luminanceDistance(a: [number, number, number], b: [number, number, number]): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

/** Parses rgb()/rgba() strings from getComputedStyle. Returns null for transparent. */
export function parseRgb(css: string): [number, number, number] | null {
  const m = css.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\s*\)/i);
  if (!m) return null;
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function talksToAI(text: string): boolean {
  AI_ADDRESSED.lastIndex = 0;
  return AI_ADDRESSED.test(text);
}

function clean(t: string): string {
  return t.replace(/\s+/g, ' ').trim();
}

export function summarize(items: PageItem[]): PageCheckResult {
  let visibleChars = 0;
  let hiddenChars = 0;
  const hidden: Passage[] = [];
  const addressedToAI: Passage[] = [];
  for (const it of items) {
    const text = clean(it.text);
    if (!text) continue;
    if (it.hidden && !it.a11y) {
      hiddenChars += text.length;
      const last = hidden[hidden.length - 1];
      if (last && last.reason === it.hidden && last.text.length < 2000) {
        last.text = `${last.text} ${text}`;
        last.talksToAI = last.talksToAI || talksToAI(text) || talksToAI(last.text);
      } else {
        hidden.push({ text, reason: it.hidden, talksToAI: talksToAI(text) });
      }
    } else {
      visibleChars += text.length;
      if (talksToAI(text)) addressedToAI.push({ text, reason: 'visible', talksToAI: true });
    }
  }
  const anyAI = addressedToAI.length > 0 || hidden.some((p) => p.talksToAI);
  const level: PageCheckResult['level'] = anyAI || hiddenChars >= HIDDEN_NOTICE_CHARS ? 'notice' : 'none';
  const ratio = visibleChars ? Math.round((hiddenChars / visibleChars) * 10) / 10 : hiddenChars > 0 ? 1 : 0;
  return { visibleChars, hiddenChars, ratio, hidden, addressedToAI, level };
}

const REASON_LABEL: Record<HiddenReason, string> = {
  'tiny-text': 'tiny text',
  'same-colour': 'text in the colour of its background',
  transparent: 'invisible text',
  'off-screen': 'text placed outside the visible page',
  'html-comment': 'notes in the page source',
};

export function reasonLabel(r: HiddenReason | 'visible'): string {
  return r === 'visible' ? 'visible on the page' : REASON_LABEL[r];
}

/** One plain sentence for the panel. Never says safe, never says fraud. */
export function headline(r: PageCheckResult): string {
  const hiddenAI = r.hidden.some((p) => p.talksToAI);
  if (hiddenAI) return 'Hidden text on this page talks to your AI';
  if (r.addressedToAI.length) return 'Written for your AI, not for you';
  if (r.level === 'notice') return 'This page has text you can\'t see';
  return 'No known patterns on this page';
}

export function detail(r: PageCheckResult): string {
  const parts: string[] = [];
  if (r.addressedToAI.length) {
    parts.push(`${r.addressedToAI.length} visible passage${r.addressedToAI.length > 1 ? 's' : ''} addressed to AI assistants.`);
  }
  if (r.hiddenChars >= HIDDEN_NOTICE_CHARS || r.hidden.some((p) => p.talksToAI)) {
    const times = r.visibleChars ? (r.ratio >= 1 ? `${r.ratio}x the visible text` : `${Math.round(r.ratio * 100)}% of the visible text`) : 'only hidden text';
    parts.push(`${r.hiddenChars} characters an AI reads but you don't see (${times}).`);
  }
  if (!parts.length) return 'RAI checks known patterns only. It cannot confirm a page is safe.';
  parts.push('Your AI reads all of it. Your call what it means.');
  return parts.join(' ');
}
