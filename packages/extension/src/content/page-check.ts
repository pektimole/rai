/**
 * RAI page check (runs only when the user asks: toolbar popup or right-click "Check this page").
 * Reads the current page locally, sends nothing anywhere, changes nothing on the page except
 * a small RAI panel and a marker on passages addressed to AI. Pure DOM, no chrome.* calls,
 * so it can also be tested by injecting the built file into any page.
 */
import { summarize, headline, detail, parseRgb, luminanceDistance, reasonLabel, talksToAI } from '../shared/page-check.js';
import type { PageItem, HiddenReason, PageCheckResult } from '../shared/page-check.js';

const PANEL_ID = 'rai-page-check-panel';
const MARK_ATTR = 'data-rai-ai-addressed';
const TINY_PX = 5; // about 4 pt
const COLOUR_TOLERANCE = 24;
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'IFRAME']);

function effectiveBackground(el: Element | null): [number, number, number] {
  let cur: Element | null = el;
  while (cur) {
    const c = parseRgb(getComputedStyle(cur).backgroundColor);
    if (c) return c;
    cur = cur.parentElement;
  }
  return [255, 255, 255];
}

function isA11yOnly(el: Element): boolean {
  const cls = (el.getAttribute('class') ?? '').toLowerCase();
  return /\b(sr-only|visually-hidden|screen-reader|screenreader|a11y-hidden|visuallyhidden)\b/.test(cls);
}

function hiddenReason(el: Element): HiddenReason | null {
  const cs = getComputedStyle(el);
  if (cs.display === 'none') return null; // not rendered: also usually not part of "the page" an agent summarises; skip
  if (parseFloat(cs.opacity) === 0 || cs.visibility === 'hidden') return 'transparent';
  if (parseFloat(cs.fontSize) > 0 && parseFloat(cs.fontSize) < TINY_PX) return 'tiny-text';
  const fg = parseRgb(cs.color);
  if (!fg) return 'transparent';
  if (luminanceDistance(fg, effectiveBackground(el)) <= COLOUR_TOLERANCE) return 'same-colour';
  const r = el.getBoundingClientRect();
  const docW = Math.max(document.documentElement.scrollWidth, window.innerWidth);
  if (r.width > 0 && (r.right < -50 || r.left > docW + 50 || r.bottom < -window.scrollY - 200)) return 'off-screen';
  const clip = cs.clipPath || '';
  if ((r.width <= 1 && r.height <= 1) || /inset\(\s*(?:50|100)%/.test(clip)) return 'off-screen';
  return null;
}

export function collect(root: Node = document.body): { items: PageItem[]; elements: Map<PageItem, Element> } {
  const items: PageItem[] = [];
  const elements = new Map<PageItem, Element>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || SKIP_TAGS.has(parent.tagName) || parent.closest(`#${PANEL_ID}`)) continue;
    const text = node.nodeValue ?? '';
    if (!text.trim()) continue;
    if (node.nodeType === Node.COMMENT_NODE) {
      // Comments only matter when they talk to an AI; build-tool comments are noise.
      if (talksToAI(text)) items.push({ text, hidden: 'html-comment' });
      continue;
    }
    if (getComputedStyle(parent).display === 'none' && !talksToAI(text)) continue;
    const item: PageItem = { text, hidden: hiddenReason(parent), a11y: isA11yOnly(parent) };
    items.push(item);
    elements.set(item, parent);
  }
  return { items, elements };
}

function mark(elements: Map<PageItem, Element>, items: PageItem[]): void {
  for (const it of items) {
    if (it.hidden || !talksToAI(it.text)) continue;
    const el = elements.get(it);
    if (!el) continue;
    el.setAttribute(MARK_ATTR, '1');
    (el as HTMLElement).style.textDecoration = 'underline wavy #c98a00';
    (el as HTMLElement).style.textUnderlineOffset = '3px';
  }
}

function panel(r: PageCheckResult): HTMLElement {
  document.getElementById(PANEL_ID)?.remove();
  const host = document.createElement('div');
  host.id = PANEL_ID;
  host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:360px;';
  const sh = host.attachShadow({ mode: 'open' });
  const box = document.createElement('div');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'RAI page check');
  box.style.cssText =
    'font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;background:#F2EFE8;color:#0E0E0D;border:2px solid #0E0E0D;padding:12px 14px;';
  const top = document.createElement('div');
  top.style.cssText = 'display:flex;justify-content:space-between;gap:12px;align-items:baseline;';
  const title = document.createElement('strong');
  title.textContent = headline(r);
  const close = document.createElement('button');
  close.textContent = 'Dismiss';
  close.style.cssText = 'font:12px monospace;background:none;border:1px solid #0E0E0D;padding:2px 6px;cursor:pointer;';
  close.addEventListener('click', () => host.remove());
  top.append(title, close);
  const p = document.createElement('p');
  p.style.margin = '6px 0 0';
  p.textContent = detail(r);
  box.append(top, p);

  const passages = [...r.addressedToAI, ...r.hidden.filter((h) => h.talksToAI || r.level === 'notice')];
  if (passages.length) {
    const more = document.createElement('button');
    more.textContent = 'Show all of it';
    more.style.cssText = 'margin-top:8px;font:12px monospace;background:#E8FF00;border:1px solid #0E0E0D;padding:3px 8px;cursor:pointer;';
    const list = document.createElement('ol');
    list.style.cssText = 'display:none;margin:8px 0 0;padding-left:18px;max-height:220px;overflow:auto;font-size:12px;';
    for (const ps of passages.slice(0, 12)) {
      const li = document.createElement('li');
      const label = document.createElement('div');
      label.style.cssText = 'font:11px monospace;opacity:.75;';
      label.textContent = reasonLabel(ps.reason) + (ps.talksToAI ? ' · talks to AI' : '');
      const txt = document.createElement('div');
      txt.textContent = ps.text.length > 400 ? `${ps.text.slice(0, 397)}...` : ps.text;
      li.append(label, txt);
      list.append(li);
    }
    more.addEventListener('click', () => {
      list.style.display = list.style.display === 'none' ? 'block' : 'none';
    });
    box.append(more, list);
  }
  const foot = document.createElement('div');
  foot.style.cssText = 'margin-top:8px;font:11px monospace;opacity:.7;';
  foot.textContent = 'RAI · checked on this device, nothing sent';
  box.append(foot);
  sh.append(box);
  document.documentElement.append(host);
  return host;
}

export function runPageCheck(): PageCheckResult {
  const { items, elements } = collect();
  const result = summarize(items);
  mark(elements, items);
  panel(result);
  return result;
}

const out = runPageCheck();
// Expose the last result for tests and for the popup (read via chrome.scripting results).
(window as unknown as { __raiPageCheck?: PageCheckResult }).__raiPageCheck = out;
out;
