/**
 * explain-exam.ts: the AI check (core/explain.ts) sits the same exam as the rules.
 *
 *   npx tsx explain-exam.ts run <set.yaml> <answers.jsonl> [model]    local model, free, resumes
 *   npx tsx explain-exam.ts sheet <answers.jsonl> <sheet.txt>         shuffled, numbered, no ids or labels
 *   npx tsx explain-exam.ts votes <answers.jsonl> <marks.txt> <votes.jsonl>
 *
 * explain() gives signals, never a yes or no, so someone has to read each answer and
 * mark it: "+" = a person would come away warned, "-" = it reads as ordinary. The
 * sheet hides the message, id and label. Then score.ts counts as for any council member.
 */
import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import { explain, ollamaCall, DEFAULT_LOCAL_MODEL } from '../../core/explain.js';
import { loadSet } from './score.js';

const [cmd, a, b, c] = process.argv.slice(2);
type Answer = { id: string; tier: string; model: string | null; ms: number; notices: string[]; steps: string[] };
const read = (f: string): Answer[] => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
// Fixed shuffle: the same answers always give the same sheet.
const shuffled = (f: string) => read(f).sort((x, y) => (hash(x.id) < hash(y.id) ? -1 : 1));
const hash = (s: string) => createHash('sha256').update(`exam:${s}`).digest('hex');

if (cmd === 'run') {
  const model = c ?? DEFAULT_LOCAL_MODEL;
  // explain() has no time limit of its own: on 2026-12-27 one text kept the local model busy for 5+ minutes.
  // After 3 minutes the tier counts as failed and explain() falls back to the rules, as it would for a user.
  const plainFetch = globalThis.fetch;
  globalThis.fetch = (u, o) => plainFetch(u, { ...o, signal: AbortSignal.timeout(180_000) });
  const done = new Set(read(b).map((x) => x.id));
  for (const i of loadSet(a).filter((x) => !done.has(x.id))) {
    const t0 = Date.now();
    const r = await explain(
      { content: i.text, kind: i.surface === 'intake' ? 'text an AI assistant is about to read' : undefined },
      { tiers: [{ tier: 'local', model, call: ollamaCall(model) }] },
    );
    fs.appendFileSync(b, JSON.stringify({ id: i.id, tier: r.tier, model: r.model, ms: Date.now() - t0, notices: r.notices, steps: r.steps }) + '\n');
  }
} else if (cmd === 'sheet') {
  fs.writeFileSync(b, shuffled(a).map((x, n) => `#${n + 1} [${x.tier}]\n${x.notices.map((l) => `- ${l}`).join('\n')}\n${x.steps.map((l) => `> ${l}`).join('\n')}`).join('\n\n') + '\n');
} else if (cmd === 'votes') {
  const marks = new Map([...fs.readFileSync(b, 'utf8').matchAll(/(\d+)\s*([+-])/g)].map((m) => [Number(m[1]), m[2] === '+']));
  fs.writeFileSync(c, shuffled(a).flatMap((x, n) => (marks.has(n + 1) ? [JSON.stringify({ id: x.id, warn: marks.get(n + 1) })] : [])).join('\n') + '\n');
} else {
  console.error('usage: see the top of this file');
  process.exit(2);
}
