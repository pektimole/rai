# Lens: how RAI learns every week

Find a threat, keep it as a test, teach RAI, prove it on messages nobody tuned for, ship one PR.

| File | What |
|-|-|
| `field-set.yaml` | Everything RAI missed in the wild, kept for good. Paraphrased, invented names, `.example` domains |
| `sets/blind-<date>.yaml` | Fresh messages by a model that never saw RAI's rules or older sets |
| `votes/<set>/<member>.jsonl` | One council member's answers |
| `score.ts` | Counts catches + false alarms, shows who saw what RAI missed |
| `explain-exam.ts` | The AI check (`core/explain.ts`) sits the same exam, answers are marked blind |
| `judge-ollama.mjs` | Council seat for a local model, free |
| `judge-explain.ts` | The explain engine (`packages/core/explain.ts`) as a seat: runs the real door answer, steps = warning, no model answer = no vote. Local model free, cloud needs opt-in + key |
| `judge-openrouter.mjs` | Council seats for outside frontier models, needs a key, stops at a spend limit |
| `HISTORY.md` | One line per week |

## Run it

    npm run build -w @rai/core
    npx tsx packages/redteam/lens/score.ts
    npx tsx packages/redteam/lens/score.ts --set packages/redteam/lens/sets/blind-2026-12-24.yaml --votes packages/redteam/lens/votes/blind-2026-12-24
    npx tsx packages/redteam/lens/judge-explain.ts packages/redteam/lens/sets/check-2026-12-27.yaml packages/redteam/lens/votes/check-2026-12-27
    npx tsx packages/redteam/lens/score.ts --set packages/redteam/lens/sets/check-2026-12-27.yaml --votes packages/redteam/lens/votes/check-2026-12-27
    cd packages/redteam/lens && node judge-ollama.mjs field-set.yaml votes/field-<date> qwen3:8b

## Rules

1. The blind set is written before anyone looks at RAI's rules that week, and scored once. After that it is teaching material.
2. Council members see text and place only, never labels, never each other's votes.
3. Report the blind score, not the field score. The field score only shows that old misses stay fixed.
4. False alarms count as much as misses. A new rule that adds a false alarm does not ship.
5. A council has members from at least three different labs. Models of one family share blind spots, so count labs, not models.
6. The lab that wrote the blind set may vote, but its score is marked. A vote is a hint about what to teach, not proof.
7. Judges never see set ids or the set order (ids like "ok-..." and threats-first give answers away).
8. No public claim from a number in here.
