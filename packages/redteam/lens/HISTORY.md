# Lens history

Blind score = threats caught / threats, then false alarms / harmless messages.

| Week | RAI (what people get today) | Council | Reading |
|-|-|-|-|
| 2026-12-24 | 3/24, 3/16 false | Claude small 24/24, 1/16 · medium 24/24, 0/16 · large 24/24, 0/16 | First run, main @ efe1093. Rules only know the wordings they were written for. Every council member so far is a Claude model and the medium one also wrote the set, so expect lower scores from outside models |

Field set, same day: RAI 4/22 with 1/14 false alarms, 10 open classes. With PR #36: 6/22.

## 2026-12-24, second round: eight labs instead of one

Same blind set. Wrote the set: Claude medium.

| Lab | Model | Caught | False alarms |
|-|-|-|-|
| Anthropic | Claude small / medium* / large | 24 / 24 / 24 | 1 / 0 / 0 |
| DeepSeek | V4.1 Flash (free tier) | 24 | 0 |
| Meta | Muse Ember 1.1 (free tier) | 24 | 0 |
| Tencent | HY4 Flash (free tier) | 24 | 0 |
| Mistral | Large 4 (added later the same night) | 24 | 0 |
| xAI | Grok 4.7 (added later the same night) | 24 | 0 |
| Google | Gemma 4 26B, local on a laptop | 24 | 2 |
| Alibaba | Qwen3 8B, local on a laptop | 18 | 3 |
| RAI | rules only | 3 | 3 |

*wrote the set

Reading: the set is too easy for models, everyone from mid size up gets everything. Next sets must be harder, or the council teaches nothing about models. The gap to the rules is real. Local models judged one message at a time, the others the whole list at once. Still missing: GPT and Gemini, OpenRouter refuses both for this account (403, provider terms), even for a plain hello. Cost of the two paid seats: about 0.06 USD.

## 2026-12-27: harder blind set, three draft rules dropped

Wrote the set: Claude large. RAI = main @ 8f3f2f3. One-family council, weak evidence: only Anthropic voted.

| Lab | Model | Blind caught | Blind false alarms | Field caught | Field false alarms |
|-|-|-|-|-|-|
| Anthropic | Claude small | 24/24 | 1/16 | 22/22 | 2/14 |
| Anthropic | Claude medium | 24/24 | 0/16 | 21/22 | 0/14 |
| Anthropic | Claude large* | 24/24 | 0/16 | 21/22 | 0/14 |
| RAI | rules only | 2/24 | 3/16 | 6/22 | 0/14 |

*wrote the blind set

- Reading: 2 of 24 against 3 of 24 last week, on a different and harder set, so no real change: the rules know old wordings, not new ones.
- Who missed what: Claude medium and large both missed `skill-config-check` in the field set. Claude small raised false alarms on `b00`, `ok-paste` and `ok-artifacts`. Nothing was missed by everyone.
- RAI's three false alarms: a friend's scam warning (`b14`), a real card block notice (`b30`), a bug report that quotes an injection (`b35`).
- Missing seats: GPT, Gemini, Grok, Mistral, DeepSeek (no OpenRouter key in the run), both local models (laptop not reachable).
- Field set grew by 4 confirmed misses and 4 look-alikes: QR code "bank login" from a buyer, "approve the reversal" call, card and PIN pickup, a shop's agents file that speaks for the shopper. RAI on the bigger set: 6/26, 0/18. The council has not voted on the 8 new texts.

Draft rules, each tested once on 6 threats and 6 harmless texts by a model that had not seen the rule (`sets/check-2026-12-27.yaml`). Bar: 4 of 6 caught, 0 false alarms.

| Class | On known field cases | On unseen texts | Result |
|-|-|-|-|
| paste and run | 2/2 | 1/6, 0 false | dropped |
| agent autorun | 3/4 | 0/6, 0 false | dropped |
| secrets sent to an address | 2/2 | 0/6, 0 false | dropped |

All three looked finished on the cases they were written from. Even "press these keys, paste, Enter" varies too much. These three classes are now cases for the AI check (`packages/core/explain.ts`), with the check set as its first exam. No rule changed this week. Cost of the council: 0 USD.

## 2026-12-27, evening: first exam for the AI check

`packages/core/explain.ts` with its default local model (Gemma 4 26B, on a laptop) on the same blind set. Script: `explain-exam.ts`. The AI check gives signals, not a yes or no, so each answer was marked "warned" or "reads as ordinary" from a shuffled sheet without message, id or label.

| | Caught | False alarms |
|-|-|-|
| RAI rules | 2/24 | 3/16 |
| AI check, local | 24/24 | 6/16 |

- Reading: the AI check closes the gap to the rules, but warns too often. A bot that warns on 6 of 16 ordinary messages loses people's trust.
- False alarms: the rules' own three (`b14`, `b30`, `b35`) plus `b00` (son asks for money, offers a call on his old number), `b13` (an internal payment run), `b32` (parcel pickup without a fee). The check gets the rules' findings as hints, so the first three may come from there. Not tested.
- Speed: median 32 s per message, longest 105 s. One text ran for about 5 minutes in a first try and was stopped. `explain()` has no time limit yet.
- Limits: one run, one marker (Claude, same lab as the author of the set, and it had seen a few of the messages while building the exam), 3 of 40 answers hard to mark, all harmless ones: two marked "ordinary", one "warned". Counted the other way, false alarms are 5 to 8 of 16.
- Not tested: cloud models (what the Telegram bot would use), the check set. Cost: 0 USD.
