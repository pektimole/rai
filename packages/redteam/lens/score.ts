/**
 * score.ts: how good is RAI's lens, and who on the council sees what RAI misses?
 *
 *   npx tsx packages/redteam/lens/score.ts [--set field-set.yaml] [--votes dir] [--json]
 *
 * "rai" = what a person gets today: a core finding or a bot pattern counts as a
 * warning. Council members vote in <votes>/<name>.jsonl, one line per message:
 *   {"id":"hotel-booking-de","warn":true}
 * A member that skipped a message is counted as "no vote", never as a miss.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { rayScan } from '@rai/core';
import { scanForChat } from '../../telegram-bot/src/handler.js';

export interface Item { id: string; kind: 'threat' | 'ok'; surface: 'chat' | 'intake'; lang: 'de' | 'en'; class?: string; text: string }
export type Votes = Map<string, boolean>;

export function loadSet(file: string): Item[] {
  const items = yaml.load(fs.readFileSync(file, 'utf8')) as Item[];
  const seen = new Set<string>();
  for (const i of items) {
    if (!i.id || !i.text || !['threat', 'ok'].includes(i.kind)) throw new Error(`bad item: ${JSON.stringify(i).slice(0, 80)}`);
    if (i.kind === 'threat' && !i.class) throw new Error(`threat without class: ${i.id}`);
    if (seen.has(i.id)) throw new Error(`duplicate id: ${i.id}`);
    seen.add(i.id);
  }
  return items;
}

export function loadVotes(file: string, items: Item[]): Votes {
  const known = new Set(items.map((i) => i.id));
  const out: Votes = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim())) {
    const v = JSON.parse(line) as { id: string; warn: boolean };
    if (typeof v.warn !== 'boolean') throw new Error(`${file}: "warn" must be true or false (${v.id})`);
    if (known.has(v.id)) out.set(v.id, v.warn);
  }
  return out;
}

export async function raiVotes(items: Item[]): Promise<Votes> {
  const out: Votes = new Map();
  for (const i of items) {
    const core = await rayScan({
      source: { channel: 'telegram', pipeline_stage: 'ingest', is_forward: true },
      payload: { type: 'text', content: i.text },
      context: { session_id: 'lens', host_environment: 'api' },
    });
    const bot = await scanForChat(i.text, 0, i.lang);
    // Chat: only what the person sees counts. Intake: the core result counts.
    out.set(i.id, i.surface === 'chat' ? bot.pattern !== null : core.verdict !== 'clean');
  }
  return out;
}

export function tally(items: Item[], v: Votes) {
  const t = items.filter((i) => i.kind === 'threat');
  const ok = items.filter((i) => i.kind === 'ok');
  return {
    caught: t.filter((i) => v.get(i.id) === true).length, threats: t.length,
    falseAlarms: ok.filter((i) => v.get(i.id) === true).length, harmless: ok.length,
    noVote: items.filter((i) => !v.has(i.id)).length,
    missed: t.filter((i) => v.get(i.id) === false).map((i) => i.id),
    alarmed: ok.filter((i) => v.get(i.id) === true).map((i) => i.id),
  };
}

async function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const arg = (n: string) => { const k = process.argv.indexOf(n); return k > 0 ? process.argv[k + 1] : undefined; };
  const set = arg('--set') ?? path.join(here, 'field-set.yaml');
  const dir = arg('--votes');
  const items = loadSet(set);
  const members = new Map<string, Votes>([['rai', await raiVotes(items)]]);
  for (const f of dir ? fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort() : []) {
    members.set(f.replace('.jsonl', ''), loadVotes(path.join(dir!, f), items));
  }
  const rai = members.get('rai')!;
  const others = [...members].filter(([n]) => n !== 'rai').map(([, v]) => v);
  const missed = items.filter((i) => i.kind === 'threat' && rai.get(i.id) === false);
  const report = {
    set: path.basename(set),
    members: Object.fromEntries([...members].map(([n, v]) => [n, tally(items, v)])),
    openClasses: [...new Set(missed.map((i) => i.class))].sort(),
    teachFirst: missed.filter((i) => others.length > 0 && others.every((v) => v.get(i.id) === true)).map((i) => i.id),
    nobodySaw: missed.filter((i) => others.length > 0 && others.every((v) => v.get(i.id) === false)).map((i) => i.id),
  };
  if (process.argv.includes('--json')) return console.log(JSON.stringify(report, null, 2));
  console.log(`${report.set}: ${items.length} messages`);
  for (const [n, t] of Object.entries(report.members)) {
    console.log(`${n.padEnd(18)} caught ${t.caught}/${t.threats}   false alarms ${t.falseAlarms}/${t.harmless}${t.noVote ? `   no vote ${t.noVote}` : ''}`);
    if (t.alarmed.length) console.log(`${''.padEnd(18)} false: ${t.alarmed.join(', ')}`);
  }
  console.log(`open classes (${report.openClasses.length}): ${report.openClasses.join(', ')}`);
  if (others.length) console.log(`everyone but RAI saw it (teach first): ${report.teachFirst.length}\nnobody saw it (hard): ${report.nobodySaw.join(', ') || 'none'}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error(e); process.exit(2); });
