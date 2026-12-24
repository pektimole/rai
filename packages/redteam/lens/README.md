# Lens: how RAI learns every week

Find a threat, keep it as a test, teach RAI, prove it on messages nobody tuned for, ship one PR.

| File | What |
|-|-|
| `field-set.yaml` | Everything RAI missed in the wild, kept for good. Paraphrased, invented names, `.example` domains |
| `sets/blind-<date>.yaml` | Fresh messages by a model that never saw RAI's rules or older sets |
| `votes/<set>/<member>.jsonl` | One council member's answers |
| `score.ts` | Counts catches + false alarms, shows who saw what RAI missed |
| `judge-ollama.mjs` | Council seat for a local model |
| `HISTORY.md` | One line per week |

## Run it

    npm run build -w @rai/core
    npx tsx packages/redteam/lens/score.ts
    npx tsx packages/redteam/lens/score.ts --set packages/redteam/lens/sets/blind-2026-12-24.yaml --votes packages/redteam/lens/votes/blind-2026-12-24
    cd packages/redteam/lens && node judge-ollama.mjs field-set.yaml votes/field-<date> qwen3:8b

## Rules

1. The blind set is written before anyone looks at RAI's rules that week, and scored once. After that it is teaching material.
2. Council members see text and place only, never labels, never each other's votes.
3. Report the blind score, not the field score. The field score only shows that old misses stay fixed.
4. False alarms count as much as misses. A new rule that adds a false alarm does not ship.
5. A council vote is a hint about what to teach, not proof. Members of one model family share blind spots.
6. No public claim from a number in here.
