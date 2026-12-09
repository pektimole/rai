# C2PA origin-label signal: copy (L1/L5)

Source: no5-context pending-decisions/rai-c2pa-signal-spike-2026-12.md (2026-12-08 spike, c2pa-python 0.39.1, MIT OR Apache-2.0).
Rule: positive-only signal. Missing credentials is never evidence of fake (a re-save or screenshot strips them). Needs a configured C2PA trust list before "Signed by {name}" is shown; until then every signer reads as unknown.

| State | EN | DE |
|-|-|-|
| Intact, known signer | Signed by {name}. Not changed since. | Signiert von {Name}. Seitdem unverändert. |
| Intact, unknown signer | Has a signature, but we can't confirm who signed it. | Hat eine Signatur, wir können aber nicht bestätigen, wer signiert hat. |
| Changed after signing | Signed, then changed. Treat with care. | Signiert und danach verändert. Vorsicht. |
| No credentials | No origin label. That's normal for most photos and says nothing about real or fake. | Kein Herkunftsnachweis. Das ist bei den meisten Fotos normal und sagt nichts über echt oder falsch. |
