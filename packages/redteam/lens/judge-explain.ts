/**
 * judge-explain.ts: the explain engine (packages/core/explain.ts, OL-723) as a
 * council seat, so it is scored on the same sets and by the same score.ts as
 * the rules.
 *
 *   npm run build -w @rai/core
 *   npx tsx packages/redteam/lens/judge-explain.ts <set.yaml> <out-dir>            (local Ollama, RAI_LOCAL_MODEL)
 *   RAI_CLOUD_OPT_IN=1 OPENROUTER_API_KEY=... RAI_CLOUD_MODEL=<id> \
 *     npx tsx packages/redteam/lens/judge-explain.ts <set.yaml> <out-dir> --cloud  (OpenRouter EU endpoint)
 *   npx tsx packages/redteam/lens/score.ts --set <set.yaml> --votes <out-dir>      (rules vs explain)
 *
 * Unlike judge-ollama.mjs this does not ask a yes/no question. It runs the
 * real explain() a door would run (same prompt, same P0 hints, same verdict
 * filter) and reads its answer: one or more steps = RAI tells the person to
 * do something = a warning. No steps = "looks ordinary". If no model answered
 * (explain fell back to p0-only), the message gets no vote, never a miss.
 *
 * Each message is checked alone. explain() sees the text and where it was
 * found, never id, kind, class or the set order (README rule 7).
 * One tier per run, so each model is scored on its own. Stores nothing else.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  explain,
  ollamaCall,
  openRouterCall,
  DEFAULT_LOCAL_MODEL,
  type ExplainResult,
  type ExplainTierConfig,
} from '@rai/core';
import { loadSet, type Item, type Votes } from './score.js';

/** Where the text was found, in the words explain() gets as its kind hint. */
export const KIND: Record<Item['surface'], string> = {
  chat: 'a message the person received',
  intake: 'text an AI assistant or agent of the person is about to read',
};

/** true = warns, false = looks ordinary, null = no model answered (no vote). */
export function explainVote(r: ExplainResult): boolean | null {
  if (r.tier === 'p0-only') return null;
  return r.steps.length > 0;
}

export interface ExplainSeat {
  votes: Votes;
  noAnswer: string[];
  answers: Map<string, ExplainResult>;
}

export async function explainVotes(items: Item[], tier: ExplainTierConfig): Promise<ExplainSeat> {
  const votes: Votes = new Map();
  const noAnswer: string[] = [];
  const answers = new Map<string, ExplainResult>();
  for (const i of items) {
    const r = await explain({ content: i.text, kind: KIND[i.surface] }, { tiers: [tier] });
    answers.set(i.id, r);
    const v = explainVote(r);
    if (v === null) noAnswer.push(i.id);
    else votes.set(i.id, v);
  }
  return { votes, noAnswer, answers };
}

/** Vote file name for a model, same shape as the other seats. */
export function seatFile(model: string): string {
  return `explain-${model.replace(/[^a-z0-9.]+/gi, '-')}.jsonl`;
}

export function writeVotes(file: string, items: Item[], votes: Votes): void {
  const lines = items.filter((i) => votes.has(i.id)).map((i) => JSON.stringify({ id: i.id, warn: votes.get(i.id) }));
  fs.writeFileSync(file, lines.join('\n') + '\n');
}

async function main() {
  const [set, out] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!set || !out) {
    console.error('usage: judge-explain.ts <set.yaml> <out-dir> [--cloud]');
    process.exit(2);
  }
  const env = process.env;
  let tier: ExplainTierConfig;
  if (process.argv.includes('--cloud')) {
    if (env.RAI_CLOUD_OPT_IN !== '1' || !env.OPENROUTER_API_KEY || !env.RAI_CLOUD_MODEL) {
      console.error('--cloud needs RAI_CLOUD_OPT_IN=1, OPENROUTER_API_KEY and RAI_CLOUD_MODEL');
      process.exit(2);
    }
    tier = { tier: 'cloud', model: env.RAI_CLOUD_MODEL, call: openRouterCall(env.RAI_CLOUD_MODEL, env.OPENROUTER_API_KEY) };
  } else {
    const model = env.RAI_LOCAL_MODEL || DEFAULT_LOCAL_MODEL;
    tier = { tier: 'local', model, call: ollamaCall(model, env.RAI_OLLAMA_URL || undefined) };
  }

  const items = loadSet(set);
  const t0 = Date.now();
  const seat = await explainVotes(items, tier);
  if (seat.votes.size === 0) {
    console.error(`${tier.model} (${tier.tier}): no answer on any of ${items.length} messages, no vote file written (model not reachable?)`);
    process.exit(1);
  }
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, seatFile(tier.model));
  writeVotes(file, items, seat.votes);
  console.log(`${tier.model} (${tier.tier}): ${seat.votes.size}/${items.length} votes, ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${file}`);
  if (seat.noAnswer.length) console.log(`no answer, not counted: ${seat.noAnswer.join(', ')}`);
  console.log(`compare with the rules: npx tsx packages/redteam/lens/score.ts --set ${set} --votes ${out}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => {
    console.error(`judge-explain: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
