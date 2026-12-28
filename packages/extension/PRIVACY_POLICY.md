# RAI extension: privacy policy

**Last updated:** 28 December 2026
**Extension:** RAI - AI Interaction Firewall (ID `gcjplnikihpnkakjkggaikhbdphlipon`)
**Describes:** version 0.4.0. An older version from the Chrome Web Store may do less.

The bot and the website have their own page: [withrai.xyz/legal](https://withrai.xyz/legal).

## In short

- Checks run in your browser. As installed, the extension sends nothing to anyone.
- Three things can send data. All three are off until you set them up: a check with your own Anthropic key, Telegram alerts, and result reporting.
- Text you check with a right-click is kept in your browser, with the page title and address. It stays there until you remove the extension.
- No analytics, no tracking, no ads. Nothing is sold.

## What it reads

| Where | What | When |
|---|---|---|
| Claude, ChatGPT, Gemini | Text you paste and answers from the AI | While you use the page |
| Any page | The text you selected, plus the page title and address | Only when you right-click and choose "Scan with RA(I)" |
| Any page, page check | The page's text, including text you cannot see, and how it is styled | Only when you click "Check this page" in the popup or the right-click menu |
| Google's page for connected apps (`myaccount.google.com/connections`) | The names of the apps listed there, and their short descriptions if shown | When you open that page |

The first check uses fixed patterns and runs on your device.

## What stays in your browser

| What | How long |
|---|---|
| Right-click checks: the text, page title, address, time, result, and your rating if you give one | The last 1,000 entries. There is no delete button yet, removing the extension deletes them |
| Names of AI apps and other apps seen on the Google page, and the last 20 changes | Until you remove the extension |
| Number of checks and findings | Until you remove the extension |
| Strict mode on or off | Until you remove the extension |
| Your Anthropic key, Telegram bot token and chat id, if you add them | Until you press "Remove" or remove the extension |

Text you paste into a chat, AI answers and pages you check are checked in memory and not kept.

All of this is in the extension's own storage in your browser. Other websites and extensions cannot read it. RAI does not add encryption of its own, so someone with access to your computer account may be able to. "Export labelled corpus" saves your right-click checks as a file on your computer, only when you click it.

## What can leave your device

Only what you switch on.

**Your own Anthropic key.** When the first check is unsure, or finds something that is not clear-cut, the text goes from your browser straight to Anthropic (`api.anthropic.com`), with your key. It includes where the text came from (for example pasted or AI answer) and what the first check found. It does not include the page title or address. This applies to pasted text, AI answers and right-click checks, not to the page check. RAI does not see it. [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy) applies.

**Telegram alerts.** If you enter your own bot token and chat id, RAI tells your Telegram chat when an AI app is new on your Google account or its access changed: app name, provider, risk and type of access. This goes straight to Telegram.

**Result reporting.** Made for development, there is no setting for it in the extension. If someone sets a server address and token by hand, each right-click check sends its time, a random number, the result and the matched patterns there. Never the text, page title or address.

## Permissions

| Permission | Why |
|---|---|
| `storage` | Keep the data listed above in your browser |
| `contextMenus` | The right-click entries "Scan with RA(I)" and "Check this page with RAI" |
| `activeTab`, `scripting` | Read the page where you right-click or start a page check, only that tab and only then |
| `notifications` | Show the result of a right-click check |
| `claude.ai`, `chatgpt.com`, `chat.openai.com`, `gemini.google.com` | Check text on these pages |
| `myaccount.google.com` | Read the list of connected apps |

## Your choices and rights

- **Stop a feature:** press "Remove" next to the Anthropic key or Telegram in the popup.
- **Delete everything:** remove the extension from Chrome.
- **Ask us:** we do not receive your data from the extension as installed, so there is usually nothing on our side to show or delete. You can still ask at any time. You can also complain to a data protection authority: in Switzerland the FDPIC, in the EU the one where you live.

RAI is not made for children under 13.

## Changes

If the extension starts to read, keep or send something new, this page changes with it. Older versions are in the [history of this file](https://github.com/pektimole/rai/commits/main/packages/extension/PRIVACY_POLICY.md). If this page and the code disagree, please tell us. That is a bug.

## Contact

Around Capital AG, St. Alban-Tal 34, 4052 Basel, Switzerland, is responsible for the extension.
Tim-Ole Pek, go@withrai.xyz
