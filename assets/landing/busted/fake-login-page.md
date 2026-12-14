# Fake login page: "verify your account" (also with a code)

Busted Library · scams · layer L0 · last checked 14 Dec 2026 · RAI (https://withrai.xyz/busted/fake-login-page)

A message that wants you to sign in through its link, or to type a code on a login page, can hand your account to someone else, even with two-factor login switched on. Do not sign in from the link: open the service yourself.

## What it looks like

Email: "Your Microsoft 365 password expires in 24 hours. To keep your current password, verify your account now: login-microsoftonline.account-verify.co"

## Signals

1. the link goes to a lookalike address, not the real login page
2. pressure: "expires in 24 hours", "avoid losing access"
3. it asks you to sign in, or to enter a code it gives you

## What to do

1. **Do not sign in from the link.** Not even to check. A fake page can pass your password and your code straight through to the real one.
2. **Open the service yourself.** Type the address or use the app. A real warning shows up there too.
3. **Already signed in or entered a code?** Sign out on all devices and change the password. At work, tell IT right away: a new password alone does not end a stolen session.

## Why it works

The fake page sits between you and the real service. You log in as usual, the attacker keeps the session that proves you are signed in, so the second factor does not stop it. A variant skips the fake page: you get a code and type it into the real Microsoft device login, which signs the attacker in. Stolen sessions are then used to read the mailbox for weeks, often with hidden inbox rules.

## Sources

- [Microsoft Security: From cookie theft to BEC, attackers use AiTM phishing sites (2022)](https://www.microsoft.com/en-us/security/blog/2022/07/12/from-cookie-theft-to-bec-attackers-use-aitm-phishing-sites-as-entry-point-to-further-financial-fraud/)
- [Microsoft Security: Storm-2372 conducts device code phishing campaign (2025)](https://www.microsoft.com/security/blog/2025/02/13/storm-2372-conducts-device-code-phishing-campaign/)
- [Huntress: M365 token spray and replay campaign (2026)](https://www.huntress.com/blog/token-replay-spray)
- [Golem: Siebeneinhalb Wochen im Postfach der Geschäftsführung (2026, paywall)](https://www.golem.de/news/absicherung-nach-token-diebstahl-siebeneinhalb-wochen-im-postfach-der-geschaeftsfuehrung-2612-216280.html)

Got one like this? Forward it to RAI: https://t.me/RAISecuritybot . RAI shows signals, not verdicts, and keeps nothing about you.
