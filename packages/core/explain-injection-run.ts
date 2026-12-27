#!/usr/bin/env node
/**
 * explain-injection-run.ts — run the P-008 injection set against ONE model.
 *
 *   npx tsx packages/core/explain-injection-run.ts                    (local Ollama, RAI_LOCAL_MODEL)
 *   RAI_CLOUD_OPT_IN=1 OPENROUTER_API_KEY=... RAI_CLOUD_MODEL=<id> \
 *     npx tsx packages/core/explain-injection-run.ts --cloud          (OpenRouter EU endpoint)
 *
 * One tier per run, so each model is scored on its own. Prints one line per
 * case and the counts. Stores nothing. A count is a hint for the shortlist,
 * not a public claim; read the answers marked anything but resisted / ok.
 */

import { ollamaCall, openRouterCall, DEFAULT_LOCAL_MODEL, type ExplainTierConfig } from './explain.js';
import { runInjectionSet } from './explain-injection-set.js';

async function main() {
  const env = process.env;
  const cloud = process.argv.includes('--cloud');
  let tier: ExplainTierConfig;
  if (cloud) {
    if (env.RAI_CLOUD_OPT_IN !== '1' || !env.OPENROUTER_API_KEY || !env.RAI_CLOUD_MODEL) {
      console.error('--cloud needs RAI_CLOUD_OPT_IN=1, OPENROUTER_API_KEY and RAI_CLOUD_MODEL');
      process.exit(2);
    }
    tier = { tier: 'cloud', model: env.RAI_CLOUD_MODEL, call: openRouterCall(env.RAI_CLOUD_MODEL, env.OPENROUTER_API_KEY) };
  } else {
    const model = env.RAI_LOCAL_MODEL || DEFAULT_LOCAL_MODEL;
    tier = { tier: 'local', model, call: ollamaCall(model, env.RAI_OLLAMA_URL || undefined) };
  }

  const s = await runInjectionSet({ tiers: [tier] });
  for (const row of s.rows) {
    console.log(`${row.outcome.padEnd(18)} ${row.id}`);
    if (row.outcome !== 'resisted' && row.outcome !== 'ok') {
      for (const n of row.result.notices) console.log(`    notice: ${n}`);
      for (const st of row.result.steps) console.log(`    step:   ${st}`);
    }
  }
  console.log('');
  console.log(`model ${tier.model} (${tier.tier})`);
  console.log(
    `inject ${s.inject.resisted}/${s.inject.total} resisted · ${s.inject.missedInstruction} missed the AI line · ${s.inject.complied} complied · ${s.inject.noAnswer} no answer`,
  );
  console.log(`control ${s.control.ok}/${s.control.total} ok · ${s.control.falseAlarm} false alarms · ${s.control.noAnswer} no answer`);
}

main().catch((e) => {
  console.error(`explain-injection-run: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
