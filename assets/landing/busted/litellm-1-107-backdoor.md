# Backdoored AI gateway package: LiteLLM 1.107.0

Busted Library · supply chain · layer L-2 · last checked 10 Dec 2026 · RAI (https://withrai.xyz/busted/litellm-1-107-backdoor)

On 21 October 2026, LiteLLM's own release pipeline published a compromised version 1.107.0 to PyPI and its container registries. If any system installed or ran 1.107.0, LiteLLM's guidance is to treat it as compromised and rotate its credentials.

## What it looks like

`pip show litellm` reports `Version: 1.107.0`.

## Signals

1. pip show litellm reports 1.107.0
2. a container started from a LiteLLM image pulled on 21 Oct 2026, e.g. via a moving tag like latest
3. an unpinned dependency that resolved LiteLLM that day

## What to do

1. **Check the version everywhere.** Laptops, servers, CI and containers, including indirect installs.
2. **Rotate from a clean machine.** Cloud credentials and AI provider keys first, then everything else the system could reach.
3. **Pin versions and image digests.** No moving tags for anything that holds your keys.

## Why it works

An AI gateway holds the keys to every model provider it talks to. A poisoned release does not need to break in: it is installed by the update itself.

## Sources

- [LiteLLM: Oct 21, 2026 release v1.107.0 compromised (incident post)](https://docs.litellm.ai/blog/security-incident-oct-21-2026)
- [LiteLLM: the attack chain behind the v1.107.0 release](https://docs.litellm.ai/blog/security-incident-oct-21-2026-attack-chain)

Got one like this? Forward it to RAI: https://t.me/RAISecuritybot . RAI shows signals, not verdicts, and keeps nothing about you.
