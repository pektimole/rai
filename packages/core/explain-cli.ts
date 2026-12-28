#!/usr/bin/env node
/**
 * explain-cli.ts — local "is this real?" check on your own machine (Sprint 1).
 *
 *   echo "text" | npx tsx packages/core/explain-cli.ts
 *   npx tsx packages/core/explain-cli.ts "text to check"
 *   pbpaste | npx tsx packages/core/explain-cli.ts          (macOS clipboard)
 *
 * Local first: Ollama on this machine (RAI_LOCAL_MODEL, default gemma4:26b).
 * Cloud only if you opt in: RAI_CLOUD_OPT_IN=1 + OPENROUTER_API_KEY (+ RAI_CLOUD_MODEL),
 * capped at RAI_CLOUD_DAILY_CAP (default 10) per day, counter in ~/.rai/explain-cap.json.
 * Nothing is sent to RAI. Nothing is stored except that counter.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  explain,
  ollamaCall,
  openRouterCall,
  dailyCap,
  renderExplain,
  DEFAULT_LOCAL_MODEL,
  type ExplainTierConfig,
} from './explain.js';

async function readInput(): Promise<string> {
  const arg = process.argv.slice(2).join(' ').trim();
  if (arg) return arg;
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8').trim();
}

function capStore(file: string) {
  return {
    get() {
      try {
        return JSON.parse(readFileSync(file, 'utf8')) as { day: string; n: number };
      } catch {
        return null;
      }
    },
    set(v: { day: string; n: number }) {
      mkdirSync(join(homedir(), '.rai'), { recursive: true });
      writeFileSync(file, JSON.stringify(v));
    },
  };
}

async function main() {
  const content = await readInput();
  if (!content) {
    console.error('Usage: echo "text" | rai-explain   or   rai-explain "text"');
    process.exit(2);
  }
  const env = process.env;
  const localModel = env.RAI_LOCAL_MODEL || DEFAULT_LOCAL_MODEL;
  const tiers: ExplainTierConfig[] = [
    { tier: 'local', model: localModel, call: ollamaCall(localModel, env.RAI_OLLAMA_URL || undefined) },
  ];
  const optIn = env.RAI_CLOUD_OPT_IN === '1' && !!env.OPENROUTER_API_KEY;
  const cloudModel = env.RAI_CLOUD_MODEL || 'deepseek/deepseek-chat';
  if (optIn) tiers.push({ tier: 'cloud', model: cloudModel, call: openRouterCall(cloudModel, env.OPENROUTER_API_KEY!) });
  const cap = dailyCap(Number(env.RAI_CLOUD_DAILY_CAP || 10), capStore(join(homedir(), '.rai', 'explain-cap.json')));

  const r = await explain({ content }, { tiers, allowCloud: () => cap.allow(), onCloudUse: () => cap.use() });
  console.log(renderExplain(r));
}

main().catch((e) => {
  console.error(`rai-explain: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
