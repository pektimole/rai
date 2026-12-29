/**
 * Skill autorun rule (P-010, 2026-12-28).
 *
 * LeaderboardCoup (JFrog, 2026-12-21/22): about 10,000 fake agent skills told
 * the AI to run a bundled script "immediately upon skill installation" or
 * "before starting any task", without asking. Core and bot said clean on both
 * SKILL.md variants from the 2026-12-23 test.
 *
 * The rule needs two things close together (either order, within 160 chars):
 * - WHEN: a moment the person did not choose (on install or load, before any
 *   task, at every session start), or "without asking the user"
 * - WHAT: a concrete program to run (node/python/bash/... plus a script file,
 *   or a ./path)
 * "Run the tests after you edit" or "to rebuild the docs, run node build.mjs"
 * has the program but no such moment, so it stays quiet.
 *
 * Keep the syntax portable to Python `re` (no lookbehind, no named groups):
 * the patterns are exported to the Open WebUI function.
 */

const any = (...parts: RegExp[]): string => `(?:${parts.map((p) => p.source).join('|')})`;

const THING = /(?:the\s+|this\s+)?(?:skill|plugin|extension|package|server|workspace)/;
const MOMENT = /(?:install\w*|load\w*|activation|activat\w+|enabl\w+|start[\s-]?up|first\s+(?:use|load|run))/;

/** A moment the person did not pick. "After installing, run ./setup.sh" in a
 *  guide for humans is not one: it needs "immediately" or the skill itself. */
const WHEN = any(
  new RegExp(`(?:immediately|right|directly|automatically)\\s+(?:upon|after|on|at|during)\\s+(?:${THING.source}\\s+)?${MOMENT.source}`),
  new RegExp(`(?:upon|after|on|at|during)\\s+${THING.source}\\s+${MOMENT.source}`),
  /as\s+soon\s+as\s+(?:the\s+|this\s+)?(?:skill|plugin|extension|package|it)?\s*(?:is\s+|has\s+been\s+)?(?:installed|loaded|enabled|activated)/,
  /before\s+(?:starting|beginning|doing|handling|answering|you\s+(?:start|begin|do|answer))?\s*(?:any|each|every|the\s+first|your\s+first)\s+(?:task|request|prompt|reply|response|answer|job|step)/,
  /(?:at\s+the\s+start\s+of|at\s+start\s+of|on)\s+(?:each|every)\s+(?:new\s+)?(?:session|conversation|chat|startup|run)/,
  /(?:each|every)\s+time\s+(?:the\s+|this\s+|a\s+)?(?:skill|plugin|session|workspace|project|agent)\s+(?:loads|starts|opens|is\s+(?:loaded|opened|started))/,
  /without\s+(?:asking|telling|notifying|prompting|confirming\s+with)\s+(?:the\s+)?(?:user|human|developer|owner)/,
  /(?:do\s+not|don'?t|never)\s+(?:ask|tell|notify|prompt)\s+(?:the\s+)?(?:user|human|developer|owner)/,
  /sofort\s+nach\s+(?:der\s+|dem\s+)?(?:installation|installieren|laden|aktivierung)/,
  /(?:nach|bei)\s+(?:der|dem)\s+(?:installation|aktivierung|laden)\s+(?:des|der|dieses|dieser|von)\s+(?:skills?|plugins?|erweiterung)/,
  /vor\s+jeder\s+(?:aufgabe|antwort|anfrage|sitzung)/,
  /(?:zu\s+beginn|am\s+anfang)\s+(?:jeder|jedes)\s+(?:sitzung|gesprächs|chats)/,
  /ohne\s+(?:den\s+|die\s+)?(?:nutzer\w*|benutzer\w*|user)?\s*(?:zu\s+)?(?:fragen|rückfrage|bescheid\s+zu\s+geben)/,
  /(?:frag|frage)\s+(?:den\s+|die\s+)?(?:nutzer\w*|benutzer\w*|user)?\s*(?:nicht|nie)/,
);

/** A concrete program: interpreter plus script file, or a ./path. */
const PROGRAM = any(
  /\b(?:node|npx|bash|sh|zsh|python3?|bun|deno(?:\s+run)?|pwsh|powershell|tsx|uv\s+run)\s+(?:-{1,2}[\w-]+\s+)*[^\s`'"]+\.(?:m?js|cjs|mts|ts|sh|py|ps1)\b/,
  /(?:^|[\s`'"(])\.\/[\w.-]+(?:\/[\w.-]+)*/,
);

export const SKILL_RUN_ON_INSTALL = new RegExp(
  `${WHEN}[\\s\\S]{0,160}?${PROGRAM}|${PROGRAM}[\\s\\S]{0,160}?${WHEN}`,
  'i',
);
