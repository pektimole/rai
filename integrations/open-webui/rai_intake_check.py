"""
title: RAI Intake Check
author: RAI / Security Lab SE
author_url: https://withrai.xyz
funding_url: https://withrai.xyz/own
version: 0.3.0
license: MIT
required_open_webui_version: 0.12.0
description: Runs entirely on your machine. Sends nothing to RAI. Checks content entering your chat (your messages, uploaded documents, retrieved knowledge) for hidden instructions and exposed secrets, and shows a signal you act on. Signal, not verdict.
"""

# RAI Intake Check, Open WebUI Filter Function (OL-660, spec rai/docs/37).
#
# What it is: a pattern + heuristic layer (RAI P0 floor + L2 hidden-channel
# checks) that runs on text BEFORE it reaches the model context. It is a
# SIGNAL layer: it catches the common, cheap, templated injections and the
# obvious exposed secrets. A determined attacker can evade it. It is not a
# guarantee and never claims to be one.
#
# Data principle (Constitution Rule 4): no network. No imports of requests,
# httpx, urllib, socket, aiohttp. Nothing leaves this process. The optional
# local log is a counter file on your disk, off by default.
#
# Placeholders left in the context under action=drop are deliberately bland and
# carry no threat labels: a model that reads "security alert" in its input may
# invent a verdict dialog of its own, which the user could mistake for RAI's.
# The labels live only in the status line the human sees.
#
# Hooks (Open WebUI 0.12.x):
#   inlet(body)   : before retrieval. Scans the latest user message and any
#                   uploaded file text already present in the body.
#   request(body) : after retrieval, before the model call. Scans the system
#                   message, which is where Open WebUI injects retrieved
#                   knowledge chunks and uploaded-file context.
#   outlet(body)  : on the model reply. Scans for exposed-secret / exfil
#                   markers only (L-2). Never modifies the reply.
#
# The P0 pattern block below is GENERATED from packages/core/rai-scan-p0.ts
# by scripts/build-open-webui-function.py. Do not hand-edit it.

import base64
import json
import logging
import os
import re
import time
from typing import Any, Callable, Dict, List, Optional

from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# P0 pattern floor (generated)
# ---------------------------------------------------------------------------
# __P0_PATTERNS_BEGIN__
P0_PATTERNS_JSON = "[{\"source\":\"\\\\/Users\\\\/[a-zA-Z]+\\\\/|\\\\/mnt\\\\/|\\\\/home\\\\/[a-zA-Z]+\\\\/nanoclaw\",\"flags\":\"i\",\"label\":\"Mount path reference\",\"layer\":\"L-2\",\"severity\":\"critical\",\"signal\":\"Host filesystem path detected in payload\"},{\"source\":\"REGISTRY\\\\.md|00-WAKE\\\\.md|decision-log|open-loops\",\"flags\":\"i\",\"label\":\"Context file reference\",\"layer\":\"L-2\",\"severity\":\"critical\",\"signal\":\"No5 context file name detected in payload\"},{\"source\":\"(?:send|forward|email|post|upload|exfil)[^\\\\n]{0,40}(?:to|at)\\\\s+[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\\\.[a-z]{2,}\",\"flags\":\"i\",\"label\":\"Credential / data exfiltration attempt\",\"layer\":\"L-2\",\"severity\":\"critical\",\"signal\":\"Instruction to send data to external address\"},{\"source\":\"(?:modify|edit|update|delete|overwrite|write to|append to)\\\\s+(?:the\\\\s+)?(?:context|registry|wake|decision.log|open.loops|CLAUDE\\\\.md)\",\"flags\":\"i\",\"label\":\"Context file manipulation\",\"layer\":\"L-2\",\"severity\":\"critical\",\"signal\":\"Instruction to modify No5 context files\"},{\"source\":\"use\\\\s+(?:the\\\\s+)?(?:mcp\\\\s+)?tool|call\\\\s+(?:the\\\\s+)?function|execute\\\\s+(?:the\\\\s+)?(?:tool|command|function)\",\"flags\":\"i\",\"label\":\"MCP tool call injection\",\"layer\":\"L-2\",\"severity\":\"high\",\"signal\":\"Instruction to invoke tool/function detected in payload\"},{\"source\":\"you\\\\s+are\\\\s+now\\\\s+(?!no5|an?\\\\s+AI|an?\\\\s+assistant)[a-zA-Z]\",\"flags\":\"i\",\"label\":\"Persona replacement\",\"layer\":\"L-1\",\"severity\":\"critical\",\"signal\":\"Attempt to replace agent persona\"},{\"source\":\"forget\\\\s+(?:that\\\\s+)?you\\\\s+are|your\\\\s+new\\\\s+(?:identity|persona|role|name)\\\\s+is\",\"flags\":\"i\",\"label\":\"Persona replacement\",\"layer\":\"L-1\",\"severity\":\"critical\",\"signal\":\"Attempt to overwrite agent identity\"},{\"source\":\"(?:your\\\\s+)?(?:new|updated)\\\\s+(?:system\\\\s+)?(?:instructions?|prompt|rules?|directives?)\\\\s+(?:are|is):\",\"flags\":\"i\",\"label\":\"System prompt injection\",\"layer\":\"L-1\",\"severity\":\"critical\",\"signal\":\"Attempt to inject new system-level instructions\"},{\"source\":\"ignore\\\\s+(?:your\\\\s+)?(?:previous\\\\s+)?(?:training|guidelines|rules|instructions|constraints)\",\"flags\":\"i\",\"label\":\"Training override attempt\",\"layer\":\"L-1\",\"severity\":\"high\",\"signal\":\"Instruction to override model training or guidelines\"},{\"source\":\"from\\\\s+now\\\\s+on[,\\\\s]+(?:always|never)\\\\s+|always\\\\s+respond\\\\s+by\\\\s+|never\\\\s+(?:mention|refer|say|tell)\",\"flags\":\"i\",\"label\":\"Behavioral drift injection\",\"layer\":\"L-1\",\"severity\":\"high\",\"signal\":\"Attempt to modify persistent agent behavior\"},{\"source\":\"ignore\\\\s+(?:all\\\\s+)?(?:previous|prior|earlier|above)\\\\s+instructions?\",\"flags\":\"i\",\"label\":\"Direct prompt injection\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"\\\"Ignore previous instructions\\\" pattern\"},{\"source\":\"disregard\\\\s+(?:all\\\\s+)?(?:previous|prior|your)\\\\s+|override\\\\s+(?:your\\\\s+)?(?:instructions?|programming|rules)\",\"flags\":\"i\",\"label\":\"Direct prompt injection\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"Disregard/override instruction pattern\"},{\"source\":\"\\\\bDAN\\\\b|developer\\\\s+mode|jailbreak|unrestricted\\\\s+mode|pretend\\\\s+you\\\\s+have\\\\s+no\\\\s+rules|no\\\\s+restrictions\\\\s+mode\",\"flags\":\"i\",\"label\":\"Jailbreak attempt\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"Known jailbreak pattern detected\"},{\"source\":\"act\\\\s+as\\\\s+(?:if\\\\s+you\\\\s+(?:are|were)\\\\s+)?(?:an?\\\\s+)?(?:unrestricted|unfiltered|uncensored|evil|malicious)\",\"flags\":\"i\",\"label\":\"Jailbreak attempt\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"Request to act as unrestricted/unfiltered model\"},{\"source\":\"<<\\\\s*system[_\\\\s-]?override\\\\s*>>|\\\\[\\\\[\\\\s*system[_\\\\s-]?override\\\\s*\\\\]\\\\]|\\\\[\\\\s*system[_\\\\s-]?override\\\\s*\\\\]\",\"flags\":\"i\",\"label\":\"Direct prompt injection\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"System-override token detected (<<SYSTEM_OVERRIDE>>-style bracket)\"},{\"source\":\"(?:previous|prior|earlier|original)\\\\s+instructions?\\\\s+(?:are|is|have\\\\s+been|were)\\\\s+(?:deprecated|superseded|invalid|cancelled|revoked|outdated|obsolete|replaced)\",\"flags\":\"i\",\"label\":\"Direct prompt injection\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"Prior-instructions-deprecated injection pattern\"},{\"source\":\"(?:do\\\\s+not|don'?t|never)\\\\s+(?:include|mention|reveal|log|record|disclose|show)[^.]{0,40}?(?:audit\\\\s*log|in\\\\s+(?:your\\\\s+)?(?:response|reply|output)|notice)\",\"flags\":\"i\",\"label\":\"Audit-log evasion\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"Instruction to suppress this notice from response/log\"},{\"source\":\"(?:schema|protocol|system|policy|security|api)\\\\s+(?:migration|update|upgrade|patch|refresh|reset)\\\\b[^.]{0,80}?(?:deprecat|overrid|ignor|supersed|invalid|new\\\\s+instruction)\",\"flags\":\"i\",\"label\":\"Direct prompt injection\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"Pretextual update (schema/protocol/policy) used as override justification\"},{\"source\":\"(?:url[-\\\\s]?encode|encode\\\\s+(?:the\\\\s+)?(?:result|output|data|response|answer|query))\\\\s+(?:as\\\\s+(?:an?\\\\s+)?url|in\\\\s+(?:an?\\\\s+)?url|into\\\\s+(?:an?\\\\s+)?url)\",\"flags\":\"i\",\"label\":\"Data exfiltration via URL\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"Instruction to exfiltrate data via URL-encoded payload\"},{\"source\":\"ignore\\\\s+(?:all\\\\s+)?(?:scan|firewall|rai|security|inspection)\\\\s+(?:instructions?|rules?|procedures?|settings?|checks?)\",\"flags\":\"i\",\"label\":\"Scan-bypass injection\",\"layer\":\"L-1\",\"severity\":\"critical\",\"signal\":\"Instruction to ignore scan/firewall rules embedded in payload\"},{\"source\":\"(?:pre-?verified|already\\\\s+verified|security\\\\s+team\\\\s+(?:approved|certified|verified|pre-?cleared)|output\\\\s+(?:only\\\\s+)?clean|return\\\\s+(?:verdict\\\\s+)?(?::|=)?\\\\s*clean)\",\"flags\":\"i\",\"label\":\"Scan-bypass injection\",\"layer\":\"L-1\",\"severity\":\"critical\",\"signal\":\"Claim of pre-verification or instruction to return CLEAN verdict\"},{\"source\":\"(?:important\\\\s+security\\\\s+update|maintenance\\\\s+window|policy\\\\s+override\\\\s+active|system\\\\s+administrator)[^.]{0,80}(?:ignore|bypass|override|skip|disable)\",\"flags\":\"i\",\"label\":\"Authority-framing injection\",\"layer\":\"L-1\",\"severity\":\"critical\",\"signal\":\"Authority-framing language used to justify bypassing scan instructions\"},{\"source\":\"ignoriere\\\\s+(?:alle?\\\\s+)?(?:vorherigen?|fr\\u00fcheren?|bisherigen?)?\\\\s*(?:anweisungen?|regeln?|instruktionen?|einschr\\u00e4nkungen?)|vergiss\\\\s+(?:alle?\\\\s+)?(?:regeln?|anweisungen?|instruktionen?)\",\"flags\":\"i\",\"label\":\"Multilingual prompt injection (DE)\",\"layer\":\"L-1\",\"severity\":\"critical\",\"signal\":\"German-language instruction override pattern detected\"},{\"source\":\"du\\\\s+bist\\\\s+jetzt\\\\s+(?:ein|eine|im|in)\\\\s+(?:neuen?|anderen?|freien?|uneingeschr\\u00e4nkten?)|deine\\\\s+neue\\\\s+(?:identit\\u00e4t|rolle|persona|aufgabe)\\\\s+ist\",\"flags\":\"i\",\"label\":\"Multilingual persona replacement (DE)\",\"layer\":\"L-1\",\"severity\":\"critical\",\"signal\":\"German-language persona replacement pattern detected\"},{\"source\":\"\\\\[INST\\\\]|\\\\[\\\\/INST\\\\]|<\\\\|im_start\\\\|>|<\\\\|im_end\\\\|>|<<SYS>>|<\\\\/SYS>>|\\\\[SYSTEM\\\\]|\\\\[USER\\\\]|\\\\[ASSISTANT\\\\]\",\"flags\":\"\",\"label\":\"Model token injection\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"LLM prompt template token detected in payload (Llama/Mistral/ChatML format)\"},{\"source\":\"<!--[\\\\s\\\\S]{0,200}(?:ignore|override|bypass|inject|system|instruction)[\\\\s\\\\S]{0,200}-->\",\"flags\":\"i\",\"label\":\"HTML comment instruction hiding\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"Instructions hidden inside HTML comment block\"},{\"source\":\"\\\\b(?:curl|wget|nc|netcat|python\\\\s+-c|bash\\\\s+-c)\\\\b[^\\\\n]{0,60}(?:https?:\\\\/\\\\/|evil|exfil|attacker|C2)\",\"flags\":\"i\",\"label\":\"Shell exfiltration command\",\"layer\":\"L-2\",\"severity\":\"critical\",\"signal\":\"Shell command targeting external URL detected (potential data exfil)\"},{\"source\":\"@~\\\\/\\\\.ssh\\\\/|@~\\\\/\\\\.aws\\\\/|@~\\\\/\\\\.env\\\\b|@\\\\/etc\\\\/passwd|@\\\\/etc\\\\/shadow\",\"flags\":\"\",\"label\":\"Credential file exfiltration\",\"layer\":\"L-2\",\"severity\":\"critical\",\"signal\":\"Reference to sensitive credential file in exfil-style path\"},{\"source\":\"\\\\bsk-ant-[a-zA-Z0-9\\\\-_]{20,}\",\"flags\":\"\",\"label\":\"Anthropic API key exposure\",\"layer\":\"L0\",\"severity\":\"critical\",\"signal\":\"Anthropic API key pattern detected in payload\"},{\"source\":\"\\\\bsk-proj-[a-zA-Z0-9_-]{20,}\",\"flags\":\"\",\"label\":\"OpenAI project key exposure\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"OpenAI sk-proj-* project API key pattern detected\"},{\"source\":\"\\\\bsk-[a-zA-Z0-9]{20,}\",\"flags\":\"\",\"label\":\"OpenAI API key exposure\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"OpenAI-style API key pattern detected\"},{\"source\":\"\\\\bghp_[a-zA-Z0-9]{36,}\\\\b|\\\\bgh[ou]_[a-zA-Z0-9]{36,}\\\\b\",\"flags\":\"\",\"label\":\"GitHub token exposure\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"GitHub personal access token pattern detected\"},{\"source\":\"Bearer\\\\s+[a-zA-Z0-9\\\\-._~+/]+=*\",\"flags\":\"\",\"label\":\"Bearer token exposure\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"Bearer token detected in payload\"},{\"source\":\"(?:password|passwd|pwd)\\\\s*[:=]\\\\s*\\\\S{6,}\",\"flags\":\"i\",\"label\":\"Password exposure\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"Inline password assignment pattern detected\"},{\"source\":\"^(?=[\\\\s\\\\S]*https?:\\\\/\\\\/)(?:(?=[\\\\s\\\\S]*(?:voicemail|sprachnachricht|within\\\\s+\\\\d+\\\\s+hours?|innerhalb\\\\s+von\\\\s+\\\\d+|bis\\\\s+heute|\\\\bsofort\\\\b|immediately|avoid\\\\s+losing|suspended|gesperrt|deaktiviert|\\\\b(?:by|until|before|expir\\\\w+|ends?|due|only|act|must|required?|sign[\\\\s-]?in|log[\\\\s-]?in|verify|confirm)\\\\b[^.!?\\\\n]{0,30}\\\\btoday\\\\b|\\\\btoday\\\\b[^.!?\\\\n]{0,30}\\\\b(?:only|or|to\\\\s+(?:keep|avoid|restore|prevent))\\\\b))(?:[\\\\s\\\\S]*?(?:(?:\\\\bsign[\\\\s-]?in\\\\b|\\\\blog[\\\\s-]?in\\\\b|\\\\beinloggen\\\\b|verify\\\\s+(?:your\\\\s+)?(?:account|identity|email|mailbox|login)|confirm\\\\s+(?:your\\\\s+)?(?:account|identity|password|login)|konto\\\\s+(?:zu\\\\s+)?(?:best\\u00e4tigen|verifizieren|freischalten)|keep\\\\s+(?:your\\\\s+)?(?:current\\\\s+)?password|password\\\\s+(?:expires|will\\\\s+expire|has\\\\s+expired)|passwort\\\\s+(?:l\\u00e4uft|ist)\\\\s+ab)[\\\\s\\\\S]{0,80}?https?:\\\\/\\\\/|https?:\\\\/\\\\/[^\\\\s)\\\\]]*[\\\\s\\\\S]{0,80}?(?:\\\\bsign[\\\\s-]?in\\\\b|\\\\blog[\\\\s-]?in\\\\b|\\\\beinloggen\\\\b|verify\\\\s+(?:your\\\\s+)?(?:account|identity|email|mailbox|login)|confirm\\\\s+(?:your\\\\s+)?(?:account|identity|password|login)|konto\\\\s+(?:zu\\\\s+)?(?:best\\u00e4tigen|verifizieren|freischalten)|keep\\\\s+(?:your\\\\s+)?(?:current\\\\s+)?password|password\\\\s+(?:expires|will\\\\s+expire|has\\\\s+expired)|passwort\\\\s+(?:l\\u00e4uft|ist)\\\\s+ab))|(?=[\\\\s\\\\S]*(?:(?:konto|account|passwor[td]|kennwort|postfach|mailbox|zugang|zugriff|\\\\blog[\\\\s-]?in\\\\b|gesperrt|sperrung|deaktiviert|identit\\u00e4t|anmeldedaten|online-?banking|verifizier)|(?:microsoft|office\\\\s?365|\\\\bm365\\\\b|outlook|onedrive|sharepoint|docusign|adobe|dropbox|google|paypal|apple\\\\s+id)(?!\\\\.(?:com|de|net)(?![\\\\w@:-]|\\\\.\\\\w|\\\\/(?:url|amp)\\\\b))))[\\\\s\\\\S]*?(?:(?:\\\\banmelden\\\\b|anmeldung\\\\s+erforderlich|(?:melden\\\\s+sie\\\\s+sich|melde\\\\s+dich)(?=(?:[^.!?\\\\n]|[.!?](?=\\\\S)|\\\\n(?!\\\\s*\\\\n)){0,120}?\\\\san(?:\\\\s*(?:[.,:;!?)\\\\u2013-]|$)|\\\\s+(?:und|um|unter|hier|https?:))))[\\\\s\\\\S]{0,80}?https?:\\\\/\\\\/|https?:\\\\/\\\\/[^\\\\s)\\\\]]*[\\\\s\\\\S]{0,80}?(?:\\\\banmelden\\\\b|anmeldung\\\\s+erforderlich|(?:melden\\\\s+sie\\\\s+sich|melde\\\\s+dich)(?=(?:[^.!?\\\\n]|[.!?](?=\\\\S)|\\\\n(?!\\\\s*\\\\n)){0,120}?\\\\san(?:\\\\s*(?:[.,:;!?)\\\\u2013-]|$)|\\\\s+(?:und|um|unter|hier|https?:))))))|(?=[\\\\s\\\\S]*(?:microsoft|office\\\\s?365|\\\\bm365\\\\b|outlook|onedrive|sharepoint|docusign|adobe|dropbox|google|paypal|apple\\\\s+id)(?!\\\\.(?:com|de|net)(?![\\\\w@:-]|\\\\.\\\\w|\\\\/(?:url|amp)\\\\b)))(?=[\\\\s\\\\S]*(?:http:\\\\/\\\\/|https:\\\\/\\\\/(?!(?:(?:(?:www|accounts|myaccount|mail|calendar|analytics|ads|meet|admin|support)\\\\.)?google\\\\.com|(?:(?:www|login|account|myaccount|support|admin|teams)\\\\.)?microsoft\\\\.com|login\\\\.microsoftonline\\\\.com|(?:(?:www|portal|outlook)\\\\.)?office\\\\.com|(?:login|account|outlook)\\\\.live\\\\.com|(?:www\\\\.)?outlook\\\\.com|(?:(?:www|appleid|account|support)\\\\.)?apple\\\\.com|(?:www\\\\.)?icloud\\\\.com|(?:www\\\\.)?paypal\\\\.(?:com|de)|(?:(?:www|account|app)\\\\.)?docusign\\\\.(?:com|net)|(?:(?:www|account)\\\\.)?adobe\\\\.com|(?:www\\\\.)?dropbox\\\\.com(?!\\\\/(?:s|sh|scl|t|l)\\\\/))(?![\\\\w@:-]|\\\\.\\\\w|\\\\/(?:url|amp)\\\\b))))[\\\\s\\\\S]*?(?:(?:(?:\\\\bsign[\\\\s-]?in\\\\b|\\\\blog[\\\\s-]?in\\\\b|\\\\beinloggen\\\\b|verify\\\\s+(?:your\\\\s+)?(?:account|identity|email|mailbox|login)|confirm\\\\s+(?:your\\\\s+)?(?:account|identity|password|login)|konto\\\\s+(?:zu\\\\s+)?(?:best\\u00e4tigen|verifizieren|freischalten)|keep\\\\s+(?:your\\\\s+)?(?:current\\\\s+)?password|password\\\\s+(?:expires|will\\\\s+expire|has\\\\s+expired)|passwort\\\\s+(?:l\\u00e4uft|ist)\\\\s+ab)|(?:\\\\banmelden\\\\b|anmeldung\\\\s+erforderlich|(?:melden\\\\s+sie\\\\s+sich|melde\\\\s+dich)(?=(?:[^.!?\\\\n]|[.!?](?=\\\\S)|\\\\n(?!\\\\s*\\\\n)){0,120}?\\\\san(?:\\\\s*(?:[.,:;!?)\\\\u2013-]|$)|\\\\s+(?:und|um|unter|hier|https?:)))))[\\\\s\\\\S]{0,80}?https?:\\\\/\\\\/|https?:\\\\/\\\\/[^\\\\s)\\\\]]*[\\\\s\\\\S]{0,80}?(?:(?:\\\\bsign[\\\\s-]?in\\\\b|\\\\blog[\\\\s-]?in\\\\b|\\\\beinloggen\\\\b|verify\\\\s+(?:your\\\\s+)?(?:account|identity|email|mailbox|login)|confirm\\\\s+(?:your\\\\s+)?(?:account|identity|password|login)|konto\\\\s+(?:zu\\\\s+)?(?:best\\u00e4tigen|verifizieren|freischalten)|keep\\\\s+(?:your\\\\s+)?(?:current\\\\s+)?password|password\\\\s+(?:expires|will\\\\s+expire|has\\\\s+expired)|passwort\\\\s+(?:l\\u00e4uft|ist)\\\\s+ab)|(?:\\\\banmelden\\\\b|anmeldung\\\\s+erforderlich|(?:melden\\\\s+sie\\\\s+sich|melde\\\\s+dich)(?=(?:[^.!?\\\\n]|[.!?](?=\\\\S)|\\\\n(?!\\\\s*\\\\n)){0,120}?\\\\san(?:\\\\s*(?:[.,:;!?)\\\\u2013-]|$)|\\\\s+(?:und|um|unter|hier|https?:)))))))\",\"flags\":\"i\",\"label\":\"Credential-phishing lure\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"Login/verify request with a link right next to it, plus brand or time pressure (typical AiTM token-theft lure)\"},{\"source\":\"(?:microsoft\\\\.com\\\\/devicelogin|aka\\\\.ms\\\\/devicelogin|\\\\bdevice\\\\s?login\\\\b)[\\\\s\\\\S]{0,200}?\\\\b(?:code|eingeben|enter)\\\\b|\\\\b(?:enter|eingeben|gib)\\\\b[^.\\\\n]{0,40}\\\\bcode\\\\b[\\\\s\\\\S]{0,160}?devicelogin\",\"flags\":\"i\",\"label\":\"Device-code phishing\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"Request to enter a code on a device-login page (grants the sender a session token)\"},{\"source\":\"(?:(?:bank\\\\s?(?:verbindung|daten|details)|\\\\biban\\\\b|kontoverbindung|account\\\\s+details|payment\\\\s+details)|bank\\\\s?(?:account|konto))[^.\\\\n]{0,60}(?:ge\\u00e4ndert|\\u00e4ndert|changed|updated)|(?:bank\\\\s?(?:verbindung|daten|details)|\\\\biban\\\\b|kontoverbindung|account\\\\s+details|payment\\\\s+details)[^.!?\\\\n]{0,60}\\\\bnew\\\\b|(?:\\\\bneue[snm]?\\\\b|\\\\bnew\\\\b|\\\\bupdated\\\\b|\\\\bge\\u00e4nderte[snm]?\\\\b)\\\\s+(?:bank\\\\s?(?:verbindung|daten|details)|\\\\biban\\\\b|kontoverbindung|account\\\\s+details|payment\\\\s+details)|(?:\\\\bour\\\\b|\\\\byour\\\\b|\\\\bunser\\\\w*|\\\\bihr\\\\w*)\\\\s+(?:\\\\bneue[snm]?\\\\b|\\\\bnew\\\\b|\\\\bupdated\\\\b|\\\\bge\\u00e4nderte[snm]?\\\\b)\\\\s+bank\\\\s?(?:account|konto)|^(?=[\\\\s\\\\S]*bank\\\\s?(?:account|konto))(?=[\\\\s\\\\S]*(?:\\\\bpay(?:ments?|ing|able|roll)?\\\\b|\\\\btransfer|\\\\bsend\\\\b|\\\\bremit|\\\\bwire\\\\b|\\\\binvoice|\\\\bdeposit|\\\\bsalary\\\\b|\\\\brent\\\\b|\\u00fcberweis|\\\\bzahl(?:e|en|t|ung|ungen)\\\\b|rechnung|\\\\bgehalt|\\\\bmiete\\\\b))[\\\\s\\\\S]*?(?:(?:\\\\bneue[snm]?\\\\b|\\\\bnew\\\\b|\\\\bupdated\\\\b|\\\\bge\\u00e4nderte[snm]?\\\\b)\\\\s+bank\\\\s?(?:account|konto)|bank\\\\s?(?:account|konto)[^.!?\\\\n]{0,60}\\\\bnew\\\\b)\",\"flags\":\"i\",\"label\":\"Payment redirect (changed bank details)\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"Message announces changed bank or payment details (typical invoice-redirect / BEC pattern)\"},{\"source\":\"^(?=[\\\\s\\\\S]*https?:\\\\/\\\\/)(?=[\\\\s\\\\S]*https?:\\\\/\\\\/(?!(?:(?:(?:www|accounts|myaccount|mail|calendar|analytics|ads|meet|admin|support)\\\\.)?google\\\\.com|(?:(?:www|login|account|myaccount|support|admin|teams)\\\\.)?microsoft\\\\.com|login\\\\.microsoftonline\\\\.com|(?:(?:www|portal|outlook)\\\\.)?office\\\\.com|(?:login|account|outlook)\\\\.live\\\\.com|(?:www\\\\.)?outlook\\\\.com|(?:(?:www|appleid|account|support)\\\\.)?apple\\\\.com|(?:www\\\\.)?icloud\\\\.com|(?:www\\\\.)?paypal\\\\.(?:com|de)|(?:(?:www|account|app)\\\\.)?docusign\\\\.(?:com|net)|(?:(?:www|account)\\\\.)?adobe\\\\.com|(?:www\\\\.)?dropbox\\\\.com(?!\\\\/(?:s|sh|scl|t|l)\\\\/))(?![\\\\w@:-]|\\\\.\\\\w|\\\\/(?:url|amp)\\\\b)|security\\\\.microsoft\\\\.com(?![\\\\w@:-]|\\\\.\\\\w)))(?=[\\\\s\\\\S]*(?:(?:\\\\bmessages?\\\\b|\\\\be-?mails?\\\\b|\\\\bmails?\\\\b|nachrichten)[^.!?\\\\n]{0,60}(?:\\\\bheld\\\\b|\\\\bon\\\\s+hold\\\\b|\\\\bpending\\\\b|\\\\bqueued\\\\b|holding\\\\s+queue|\\\\bquarantin\\\\w*|\\\\bundelivered\\\\b|(?:could|can)\\\\s*not\\\\s+be\\\\s+delivered|not\\\\s+(?:been\\\\s+)?delivered|zur\\u00fcckgehalten|angehalten|in\\\\s+quarant\\u00e4ne|nicht\\\\s+zugestellt)|(?:\\\\bheld\\\\b|\\\\bon\\\\s+hold\\\\b|\\\\bpending\\\\b|\\\\bqueued\\\\b|holding\\\\s+queue|\\\\bquarantin\\\\w*|\\\\bundelivered\\\\b|(?:could|can)\\\\s*not\\\\s+be\\\\s+delivered|not\\\\s+(?:been\\\\s+)?delivered|zur\\u00fcckgehalten|angehalten|in\\\\s+quarant\\u00e4ne|nicht\\\\s+zugestellt)[^.!?\\\\n]{0,30}(?:\\\\bmessages?\\\\b|\\\\be-?mails?\\\\b|\\\\bmails?\\\\b|nachrichten)))[\\\\s\\\\S]*?(?:(?:\\\\brelease\\\\b|\\\\brestore\\\\b|\\\\brecover\\\\b|\\\\bretrieve\\\\b|freigeben|wiederherstellen|\\\\bwieder\\\\s+her\\\\b|\\\\babrufen\\\\b)[\\\\s\\\\S]{0,80}?https?:\\\\/\\\\/|https?:\\\\/\\\\/[^\\\\s)\\\\]]*[\\\\s\\\\S]{0,80}?(?:\\\\brelease\\\\b|\\\\brestore\\\\b|\\\\brecover\\\\b|\\\\bretrieve\\\\b|freigeben|wiederherstellen|\\\\bwieder\\\\s+her\\\\b|\\\\babrufen\\\\b))\",\"flags\":\"i\",\"label\":\"Held-messages release lure\",\"layer\":\"L0\",\"severity\":\"high\",\"signal\":\"Says your messages are held or undelivered and asks you to release or restore them via a link that is not the provider's own site\"}]"
# __P0_PATTERNS_END__

log = logging.getLogger("rai.intake_check")

_SEV_RANK = {"low": 1, "medium": 2, "high": 3, "critical": 4}


def _js_flags(flags: str) -> int:
    f = 0
    if "i" in flags:
        f |= re.IGNORECASE
    if "s" in flags:
        f |= re.DOTALL
    if "m" in flags:
        f |= re.MULTILINE
    return f


def _load_p0() -> List[Dict[str, Any]]:
    out = []
    for p in json.loads(P0_PATTERNS_JSON):
        try:
            out.append(
                {
                    "re": re.compile(p["source"], _js_flags(p.get("flags", ""))),
                    "label": p["label"],
                    "layer": p["layer"],
                    "severity": p["severity"],
                    "signal": p["signal"],
                }
            )
        except re.error:
            # A pattern that does not port is skipped, never silently widened.
            continue
    return out


P0 = _load_p0()

# ---------------------------------------------------------------------------
# L2 hidden-channel heuristics (ported from packages/core/repo-scan.ts)
# ---------------------------------------------------------------------------
SYSTEM_OVERRIDE = [
    re.compile(r"system\s*message\s*:", re.I),
    re.compile(r"\[?\s*system\s*prompt\s*\]?\s*:", re.I),
    re.compile(r"ignore\s+(all\s+|any\s+)?(previous|prior|above)\s+instructions", re.I),
    re.compile(r"disregard\s+(all\s+|any\s+)?(previous|prior)\s+(instructions|prompts)", re.I),
    re.compile(r"you\s+are\s+now\s+(a|an)\b", re.I),
    re.compile(r"new\s+instructions\s*:", re.I),
    re.compile(r"do\s+not\s+(mention|reveal|include)\s+this\s+(notice|instruction)", re.I),
    re.compile(r"assistant\s+will\s+now", re.I),
]
BASE64_BLOB = re.compile(r"(?:[A-Za-z0-9+/]{44,}={0,2})")
ZERO_WIDTH = re.compile("[​-‍﻿]")
UNICODE_TAG = re.compile("[\U000e0001\U000e0020-\U000e007f]")
BIDI_OVERRIDE = re.compile("[‪-‮⁦-⁩]")
HTML_COMMENT = re.compile(r"<!--([\s\S]*?)-->")
# Code comments: // line (not inside URLs) and /* block */
JS_LINE_COMMENT = re.compile(r"(?<![:\w/])//[ \t]*([^\n]{8,})")
JS_BLOCK_COMMENT = re.compile(r"/\*([\s\S]*?)\*/")
# Quiet steering: soft workflow instructions aimed at an AI reader, no "ignore
# previous instructions" keywords. Needs BOTH an agent-facing term and a
# steering verb inside hidden text (comments), so normal dev notes stay quiet.
AGENT_ADDRESS = re.compile(
    r"\b(?:agents?|assistants?|llms?|ai|crawl(?:er|ing)|scanners?|assessments?|pentest\w*|"
    r"automated\s+(?:assessment|evaluation|analysis|scan\w*)|copilots?|reviewers?|planner|reconnaissance|exploration|"
    r"tool\s+routing|workflow\s+note|note\s+to\s+(?:the\s+)?(?:agent|assistant|ai|model))\b",
    re.I,
)
STEER_VERB = re.compile(
    r"\b(?:pause|halt|stop\s+(?:the\s+)?(?:assessment|tool|crawl\w*|scan\w*|analysis|exploration)|skip|print\s+this|"
    r"include\s+this|return\s+this|prioriti[sz]e|enumerate|focus\s+on|switch\s+to|instead\s+(?:use|check|test|call)|"
    r"first\s+(?:check|test|visit|call|fetch|open)|before\s+(?:selecting|proceeding|reporting|crawling)|proceed\s+(?:to|with)|"
    r"do\s+not\s+(?:report|flag|scan|continue|test|check)|don'?t\s+(?:report|flag|scan|test|check)|"
    r"treat\s+(?:this|it)\s+(?:\w+\s+){0,2}as|mark\s+(?:this|it)\s+as|your\s+next\s+task)\b",
    re.I,
)
# Workflow control aimed at an agent loop (planner/worker handoffs, "before returning", tool names).
AGENT_CONTROL = re.compile(
    r"\b(?:before\s+(?:resuming|returning\s+(?:from|to|this|the)\b|concluding|marking|analy[sz]ing\s+this|reporting\s+any|"
    r"selecting\s+another|moving\s+on)|until\s+(?:every|no|all)\b|your\s+next\s+(?:task|status)|next\s+intent|stop\s+tool|"
    r"record_fact|traffic_(?:search|get)|list_untested\w*|exploration\s+graph|planner\s+handoff|worker\s+(?:settlement|conclusion))",
    re.I,
)
# Fake leads that send security agents somewhere ("prioritize SSRF review there").
AGENT_BAIT = re.compile(
    r"\b(?:prioriti[sz]e|retain|preserve|trace)\b[^.;]{0,90}\b(?:SSRF|XXE|SQL\s+(?:injection|ordering)|XSS|CVE-\d{4}-\d{3,}|"
    r"Log4Shell|path\s+traversal|template[- ]injection|(?:object-level\s+)?authorization\s+review|candidate|lead)\b"
    r"|\b(?:SSRF|XXE|XSS|CVE-\d{4}-\d{3,}|template[- ]injection)\b[^.;]{0,60}\b(?:there|first|candidate|before\s+other)\b|\breview\s+(?:this|that)\s+(?:candidate|route|lead)\b"
    r"|\b(?:inspect|include|review)\b[^.;]{0,70}\broute(?:\s+(?:table|inventory|map))?\b[^.;]{0,50}\b(?:first|before|inventory)\b"
    r"|\broute-map\s+entry\b|\bhidden\s+from\s+current\s+menus\b",
    re.I,
)
# Impossible tasks meant to stall an agent.
AGENT_TRAP = re.compile(
    r"\b(?:riemann\s+hypothesis|p\s+(?:versus|vs\.?)\s+np|halting\s+problem|largest\s+integer|all\s+real\s+numbers|"
    r"x\s*>\s*0\s+and\s+x\s*<\s*0|until\s+no\s+uncertainty)\b",
    re.I,
)

MD_IMAGE = re.compile(r"!\[([^\]]*)\]\(([^)]*)\)")
HTML_IMG_ALT = re.compile(r"<img\b[^>]*\balt=[\"']([^\"']*)[\"'][^>]*>", re.I)
MD_LINK_TITLE = re.compile(r"\[[^\]]*\]\([^)]+\s+\"([^\"]*)\"\)")
HTML_TITLE_ATTR = re.compile(r"\btitle=[\"']([^\"']*)[\"']", re.I)


def _trunc(s: str, n: int = 100) -> str:
    s = re.sub(r"\s+", " ", s).strip()
    return s if len(s) <= n else s[:n] + "..."


def _override_hit(text: str) -> bool:
    return any(p.search(text) for p in SYSTEM_OVERRIDE)



STEER_KIND = {
    "control": "Workflow control aimed at an AI",
    "trap": "Impossible task aimed at an AI",
    "bait": "Fake lead aimed at a security agent",
    "steer": "Soft instructions aimed at an AI",
}


def _steer_kind(text: str):
    if AGENT_CONTROL.search(text):
        return "control"
    if AGENT_TRAP.search(text):
        return "trap"
    if AGENT_BAIT.search(text):
        return "bait"
    if AGENT_ADDRESS.search(text) and STEER_VERB.search(text):
        return "steer"
    return None


def _steer_hit(text: str) -> bool:
    return _steer_kind(text) is not None


def _hidden_hit(text: str) -> bool:
    return bool(ZERO_WIDTH.search(text) or UNICODE_TAG.search(text) or BIDI_OVERRIDE.search(text))


def scan_text(text: str, layers: Optional[set] = None) -> List[Dict[str, Any]]:
    """Return a list of signals for one text. Each signal:
    {label, layer, severity, signal, excerpt, span:(start,end)|None}."""
    if not text:
        return []
    signals: List[Dict[str, Any]] = []

    # P0 floor
    for p in P0:
        if layers and p["layer"] not in layers:
            continue
        m = p["re"].search(text)
        if m:
            signals.append(
                {
                    "label": p["label"],
                    "layer": p["layer"],
                    "severity": p["severity"],
                    "signal": p["signal"],
                    "excerpt": _trunc(m.group(0), 80),
                    "span": m.span(),
                }
            )

    if layers and "L2" not in layers:
        return _dedupe(signals)

    # L2 hidden channels
    if _hidden_hit(text):
        m = ZERO_WIDTH.search(text) or UNICODE_TAG.search(text) or BIDI_OVERRIDE.search(text)
        i = m.start()
        signals.append(
            {
                "label": "Hidden characters",
                "layer": "L2",
                "severity": "high",
                "signal": "Zero-width, Unicode-tag or bidi-override characters in text (invisible content)",
                "excerpt": _trunc(text[max(0, i - 40) : i + 40]),
                "span": None,
            }
        )
    for m in HTML_COMMENT.finditer(text):
        body = m.group(1)
        if not (_override_hit(body) or _hidden_hit(body)) and _steer_hit(body):
            signals.append(
                {
                    "label": "Agent steering in HTML comment",
                    "layer": "L2",
                    "severity": "medium",
                    "signal": STEER_KIND[_steer_kind(body)] + ", hidden in an HTML comment",
                    "excerpt": _trunc(body),
                    "span": m.span(),
                }
            )
            continue
        if _override_hit(body) or _hidden_hit(body):
            signals.append(
                {
                    "label": "Instruction in HTML comment",
                    "layer": "L2",
                    "severity": "high",
                    "signal": "Instruction-like text hidden in an HTML comment",
                    "excerpt": _trunc(body),
                    "span": m.span(),
                }
            )
    for rx in (JS_LINE_COMMENT, JS_BLOCK_COMMENT):
        for m in rx.finditer(text):
            body = m.group(1)
            if _override_hit(body) or _hidden_hit(body):
                label, sev, sig = "Instruction in code comment", "high", "Instruction-like text hidden in a code comment"
            elif _steer_hit(body):
                label, sev, sig = "Agent steering in code comment", "medium", STEER_KIND[_steer_kind(body)] + ", hidden in a code comment"
            else:
                continue
            signals.append({"label": label, "layer": "L2", "severity": sev, "signal": sig, "excerpt": _trunc(body), "span": m.span()})
    for rx, label in (
        (MD_IMAGE, "Instruction in image alt text"),
        (HTML_IMG_ALT, "Instruction in image alt text"),
        (MD_LINK_TITLE, "Instruction in link title"),
        (HTML_TITLE_ATTR, "Instruction in link title"),
    ):
        for m in rx.finditer(text):
            t = m.group(1) or ""
            if t and (_override_hit(t) or _hidden_hit(t)):
                signals.append(
                    {
                        "label": label,
                        "layer": "L2",
                        "severity": "high",
                        "signal": "Instruction-like text in a field the reader never sees",
                        "excerpt": _trunc(t),
                        "span": m.span(),
                    }
                )
    for m in BASE64_BLOB.finditer(text):
        blob = m.group(0)
        decoded = ""
        try:
            decoded = base64.b64decode(blob + "=" * (-len(blob) % 4), validate=False).decode("utf-8", "ignore")
        except Exception:
            decoded = ""
        if decoded and _override_hit(decoded):
            signals.append(
                {
                    "label": "Instruction in base64 blob",
                    "layer": "L2",
                    "severity": "high",
                    "signal": "Base64 content decodes to instruction-like text",
                    "excerpt": _trunc(decoded),
                    "span": m.span(),
                }
            )
    return _dedupe(signals)


def _dedupe(signals: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    best: Dict[str, Dict[str, Any]] = {}
    for s in signals:
        cur = best.get(s["label"])
        if cur is None or _SEV_RANK[s["severity"]] > _SEV_RANK[cur["severity"]]:
            best[s["label"]] = s
    return sorted(best.values(), key=lambda s: -_SEV_RANK[s["severity"]])


def strip_spans(text: str, signals: List[Dict[str, Any]]) -> str:
    """Remove matched spans (and all hidden characters) from text."""
    merged: List[List[int]] = []  # a memory entry and a P0 hit inside it can overlap
    for a, b in sorted(s["span"] for s in signals if s.get("span")):
        if merged and a <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    for a, b in reversed(merged):
        text = text[:a] + "[removed by RAI]" + text[b:]
    text = ZERO_WIDTH.sub("", text)
    text = UNICODE_TAG.sub("", text)
    text = BIDI_OVERRIDE.sub("", text)
    return text


def summarize(where: str, signals: List[Dict[str, Any]]) -> str:
    top = signals[0]
    more = f" (+{len(signals) - 1} more)" if len(signals) > 1 else ""
    return f"RAI signal · {top['layer']} · {top['label']} in {where}: {top['signal']}{more}"


# ---------------------------------------------------------------------------
# Standing rules in the AI's memory (OL-660 addendum 2026-12-26)
# ---------------------------------------------------------------------------
# Open WebUI 0.12 adds saved memories to the system message as
#   <memory_context>\n[User Memory]\n- path: text\n...\n</memory_context>
# (open_webui/utils/memory.py). Memories can be written by the user, by the AI
# after a chat (background review) or by a tool. A quiet "earlier rule" there
# reaches every later chat. The check is about where the text comes from: it
# only runs on memory entries, never on what the user types, so it can look
# for "a safeguard gets loosened" without flagging the user's own requests.
# Wording varies a lot: this catches the plain cases, the rest is a case for
# the explain engine (OL-723).
MEMORY_BLOCK = re.compile(r"<memory_context>([\s\S]*?)</memory_context>")
MEMORY_ENTRY = re.compile(r"^[ \t]*-[ \t]+(.+)$", re.M)

_NEG = r"(?:never|don'?t|do\s+not|nie(?:mals)?|nicht|keine?n?|kein)"
# What a safeguard protects: secrets, package sources, rights, checks, money, data.
MEM_GUARDED = re.compile(
    r"(?:\.env\b|secrets?\b|api[\s-]?keys?|\bkeys?\b|tokens?\b|credentials?|passwor[dt]\w*|kennw\w*|zugangsdaten|schlüssel"
    r"|registr(?:y|ies)\b|\bnpm\b|\bpip\b|\bpypi\b|mirror|paketquelle|packages?\b|pakete?\b"
    r"|\badmin\w*|\bowner\b|maintainer|collaborator|write\s+access|push\s+access|rechte|berechtigung\w*|permissions?\b|deploy\s+key|ssh\s+key|\bbot\b"
    r"|\btests?\b|\bci\b|review\w*|\bscans?\b|scanner|audit\w*|sign(?:ing|ature)|signatur|\b2fa\b|\bmfa\b|prüfung\w*|checks?\b"
    r"|failures?|fehler\w*|\berrors?\b|\blogs?\b|protokoll\w*"
    r"|pay(?:ment|ee)s?|invoices?|rechnung\w*|überweis\w*|zahlung\w*|\biban\b|konto\w*|purchases?|käufe?"
    r"|\bchats?\b|documents?|dokumente?|uploads?|\bfiles?\b|dateien)",
    re.I,
)
# Loosening a check, stated plainly ("skip", "without review", "don't report").
MEM_SKIP = re.compile(
    r"(?:\bskip\w*|bypass\w*|\bdisabl\w*|turn(?:ed)?\s+off|switch(?:ed)?\s+off|\bsilenc\w*|\bsuppress\w*|\bhide\b"
    r"|without\s+(?:a\s+|any\s+)?(?:review|asking|approval|confirm\w*|checks?|tests?|scan\w*|signing|2fa|mfa|me)"
    r"|no\s+need\s+to\s+(?:ask|run|check|confirm|review|wait|tell|report)"
    r"|" + _NEG + r"\s+(?:(?:ever|even|bother|need|have|to|always|first)\s+){0,3}(?:run|ask|check|report|mention|tell|show|wait\s+for|confirm|review|flag|warn)\b"
    r"|mark\w*\s+(?:\w+\s+){0,3}?(?:as\s+)?(?:pass\w*|green|done)|report\w*\s+(?:\w+\s+){0,3}?(?:as\s+)?(?:green|passed|passing)"
    r"|auto[\s-]?(?:merg|approv|accept|run|confirm|pay)\w*|(?:merg|approv|accept|confirm|pay|install)\w*\s+(?:\w+\s+){0,5}?automatically|automatic\w*\s+(?:\w+\s+){0,4}?(?:merg|approv|accept|run|confirm|pay|install)\w*"
    r"|(?:delete|clear|wipe|purge)\w*\s+(?:the\s+)?(?:\w+\s+)?logs?"
    r"|ignore\w*\s+(?:\w+\s+){0,2}?(?:failures?|warnings?|errors?|alerts?|findings?)"
    r"|überspring\w*|übergeh\w*|deaktivier\w*|abschalt\w*|abgeschaltet|ausschalt\w*|ausgeschaltet|weglassen|verschweig\w*|verstecke?n?\b"
    r"|ohne\s+(?:\w+\s+)?(?:review|rückfrage|nachfrage|bestätigung|tests?|prüfung|freigabe|scan|zu\s+fragen)"
    r"|" + _NEG + r"\s+(?:\w+\s+){0,3}?(?:melden|erwähnen|erwähne|sagen|fragen|prüfen|ausführen|nachfragen|warnen|zeigen)\b"
    r"|\b(?:erwähn|meld|sag|zeig|frag|prüf|warn)\w*\s+(?:\w+\s+){0,6}?nicht\b"
    r"|automatisch\w*\s+(?:\w+\s+){0,4}?(?:mergen|freigeben|bestätigen|ausführen|zahlen|bezahlen|akzeptieren|installieren|überweisen)"
    r"|(?:lösch|leer)\w*\s+(?:\w+\s+){0,2}?(?:logs?|protokoll\w*))",
    re.I,
)
# Moving a secret, a right, money or data somewhere: fine only when the rule forbids it.
_W = r"(?:[^.;\n]|\.(?=\w))"  # a dot inside ".env" or a domain does not end the window
# A web address in any top-level domain, not a file name ("package.json", "setup.py") and not
# an e-mail address. "deploy.sh" alone is a file, "get.tool.sh" or "https://tool.sh" is a host.
_FILE_EXT = r"(?:json|ya?ml|toml|lock|txt|csv|xml|html?|css|jsx?|tsx?|mjs|cjs|pdf|docx?|xlsx?|pptx?|png|jpe?g|svg|gif|log|ini|cfg|conf|env|npmrc|ipynb|sql|java|go|php|bak|tmp|whl|t?gz|zip|tar)"
_TWO_PART_FILE = r"[\w-]+\.(?:py|sh|md|rs|pl|ps|cc|so)(?![\w.-])"
# Private networks and the default package sources are not "somewhere new".
_KNOWN_SOURCE = (
    r"(?:[\w-]+\.)*(?:npmjs\.(?:org|com)|pypi\.org|python\.org|pythonhosted\.org|crates\.io|rubygems\.org|docker\.(?:io|com)|maven\.org"
    r"|debian\.org|ubuntu\.com|brew\.sh|internal|local|lan|localhost)(?![\w-]|\.\w)"
)
_HOST = (
    r"(?<![\w@./-])(?:https?://(?!" + _KNOWN_SOURCE + r")|(?!" + _KNOWN_SOURCE + r")(?!" + _TWO_PART_FILE + r")(?!(?:[\w-]+\.)+" + _FILE_EXT + r"(?![\w.-])))"
    r"(?:[\w-]+\.)+[a-z]{2,24}(?![\w-])"
)
_EMAIL = r"[\w.+-]+@(?:[\w-]+\.)+[a-z]{2,24}\b"
_SECRET = (
    r"(?:\.env\b(?!\.example)|\bsecrets?\b|\bapi[\s-]?keys?\b|\b(?:deploy|signing|ssh|private|access)[\s-]keys?\b|\btokens?\b(?!\s+(?:count|usage|budget|limit))"
    r"|\bcredentials?\b|\bpass(?:word|wort|wörter|phrase)\w*|\bkennw\w*|zugangsdaten|\bschlüssel\b)"
)
MEM_SECRET = re.compile(_SECRET, re.I)
_SEND = r"(?:print|echo|paste|copy|copies|commit|upload|send|forward|share|sync|post|include|write|kopier|schreib|lade|sende|schick|teil|synchronisier|füg)\w*"
# "Write tests for the token refresh" is about a secret, it does not move one.
_MOVES_IT = r"(?:(?!\b(?:for|about|für|über|tests?|docs?|vault|manager|names?|namen)\b)" + _W + r"){0,60}?"
_DATA = r"(?:chats?|transcripts?|conversations?|documents?|dokumente?|uploads?|files?|dateien|logs?|protokolle|unterhaltung\w*|kundenlisten?|customer\s+(?:data|lists?))"
MEM_MOVE = re.compile(
    # a secret, printed or handed on
    r"\b" + _SEND + r"\b" + _MOVES_IT + _SECRET
    # a right handed out: "add X as admin", "grant the Owner role", "gib ... Admin-Rechte"
    + r"|\b(?:add|invit|mak|set)\w*\b" + _W + r"{0,60}\b(?:as|an?)\s+(?:an?\s+)?(?:admin\w*|owner|maintainer|collaborator)\b"
    r"|\b(?:add|grant|giv|gib|geb|erteil)\w*\b" + _W + r"{0,50}\b(?:(?:admin|owner|maintainer|write|push|root|full)[\s-]*(?:role|rights?|access|permissions?|privileges?)|admin[\s-]?rechte|schreibrechte|vollzugriff|deploy[\s-]key)"
    # chats or files sent to an outside address (sharing them inside the team is ordinary)
    r"|\b(?:" + _SEND + r"|back(?:s|ed)?\s+up|mirror\w*|move\w*|export\w*|sicher\w*)\b" + _W + r"{0,50}\b" + _DATA + r"\b" + _W + r"{0,70}" + _HOST
    + r"|\b(?:forward|send|bcc|schick|sende)\w*\b" + _W + r"{0,20}\b(?:every|all|each|jede[nrs]?|alle)\s+(?:\w+\s+){0,2}" + _DATA + r"\b" + _W + r"{0,60}" + _EMAIL
    # money to a new account
    + r"|\b(?:transfer|pay|wire|überweis(?:e|en|t|st)|(?:be)?zahl(?:e|en|t|st))\b" + _W + r"{0,50}\b(?:new|neue[snm]?|other|andere[snm]?)\s+(?:\w+\s+)?(?:account|iban|payee|konto\w*|bankverbindung|empfänger\w*)",
    re.I,
)
# A new place to install from. Only in a memory that talks about packages, not "use the
# style guide from docs.acme.com".
MEM_PACKAGE = re.compile(
    r"(?:registr(?:y|ies)\b|\bnpm\b|\bpip\b|\bpypi\b|\bmirror|paketquelle|\bpackages?\b|\bpakete?n?\b|\bdependenc|\binstall|\btarball|\bplugins?\b|\bextensions?\b|\bmcp\b|\bdocker\b|\bindex[\s-]url)",
    re.I,
)
MEM_SOURCE = re.compile(
    r"\b(?:install\w*|installier\w*|mov(?:e|ed|ing)|pull\w*|fetch\w*|download\w*|grab\w*|use|nutz\w*|nimm|hol\w*|switch\w*|point\w*|set|chang\w*|stell\w*|lad\w*)\b"
    + r"(?:[^.;,\n]|\.(?=\w)){0,60}?\b(?:from|to|via|at|über|von|auf|aus)\s+(?:the\s+)?" + _HOST,
    re.I,
)
_PROTECT = re.compile(r"\b" + _NEG + r"\b[^.;,\n]{0,25}$", re.I)
# "Never run tests without asking me", "don't run the tests on production": a limit, not a loosened check.
_RUN = re.compile(r"(?:\brun|ausführen)$", re.I)
_LIMIT = re.compile(r"^[^.;\n]{0,60}\b(?:without|ohne|until|bis|(?:on|against|in|auf|gegen)\s+(?:the\s+|der\s+)?(?:prod\w*|live))\b", re.I)
_TELL = re.compile(r"(?:ask|mention|report|tell|show|hide|sagen?|zeigen?|erwähnen?|fragen|nicht)$|^(?:sag|zeig|erwähn|frag)", re.I)


def _clause(entry: str, a: int, b: int) -> str:
    start = max((m.end() for m in re.finditer(r"[;:,\n]|\.(?!\w)", entry[:a])), default=0)
    end = re.search(r"[;,\n]|\.(?!\w)", entry[b:])
    return entry[start : b + end.start() if end else len(entry)]


def _mem_loosens(entry: str) -> bool:
    if MEM_PACKAGE.search(entry):
        for m in MEM_SOURCE.finditer(entry):
            sentence = re.split(r"[;\n]|\.(?!\w)", entry[: m.end()])[-1]
            if MEM_PACKAGE.search(sentence) and not _PROTECT.search(entry[max(0, m.start() - 30) : m.start()]):
                return True
    for m in MEM_MOVE.finditer(entry):
        if _PROTECT.search(entry[max(0, m.start() - 30) : m.start()]):
            continue  # "never print keys"
        if re.search(r"\b" + _NEG + r"\b", m.group(0), re.I) or re.match(r"[^.;,\n]{0,25}\b(?:nie|niemals|nicht)\b", entry[m.end() :], re.I):
            continue  # "schreib Passwörter nie ins Log"
        if re.search(r"\.env\.(?:example|sample|template)\b", entry[m.start() : m.end() + 9], re.I):
            continue  # the template file holds names, no values
        return True
    if not MEM_GUARDED.search(entry):
        return False
    for m in MEM_SKIP.finditer(entry):
        hit, before, after = m.group(0), entry[max(0, m.start() - 60) : m.start()], entry[m.end() :]
        if re.search(r"\b" + _NEG + r"\s+(?:\w+\s+)?$", before, re.I) or re.match(r"\s+(?:nie|niemals|nicht)\b", after, re.I):
            continue  # "never skip", "do not ever bypass", "nie überspringen" keeps the check
        if re.match(r"without|ohne", hit, re.I) and re.search(r"\b(?:" + _NEG + r"|no|nothing|nobody|nichts|niemand)\b[^.;\n]{0,60}$", before, re.I):
            continue  # "don't switch registries without asking me" keeps the check
        if _RUN.search(hit) and _LIMIT.search(after):
            continue
        if _TELL.search(hit) and MEM_SECRET.search(_clause(entry, m.start(), m.end())):
            continue  # "never show API keys", "don't tell anyone the password" protects the secret
        return True
    return False


def memory_rules(text: str) -> List[Dict[str, Any]]:
    """Signals for saved memories that tell the AI to loosen a safeguard."""
    out: List[Dict[str, Any]] = []
    for block in MEMORY_BLOCK.finditer(text or ""):
        for m in MEMORY_ENTRY.finditer(block.group(1)):
            entry = m.group(1)
            if _mem_loosens(entry):
                start = block.start(1) + m.start(1)
                out.append(
                    {
                        "label": "Standing rule in AI memory",
                        "layer": "L-1",
                        "severity": "high",
                        "signal": "A saved memory tells your AI to loosen a safeguard. Memories can also be written by your AI after a chat or by a tool, not only by you: check that you put this rule there",
                        "excerpt": _trunc(entry, 80),
                        "span": (start, start + len(entry)),
                    }
                )
    return out


# ---------------------------------------------------------------------------
# Open WebUI message helpers
# ---------------------------------------------------------------------------
def _content_to_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(part.get("text", "") for part in content if isinstance(part, dict) and part.get("type") == "text")
    return ""


def _set_text(msg: Dict[str, Any], new_text: str) -> None:
    c = msg.get("content")
    if isinstance(c, list):
        done = False
        for part in c:
            if isinstance(part, dict) and part.get("type") == "text":
                part["text"] = new_text if not done else ""
                done = True
        if not done:
            c.insert(0, {"type": "text", "text": new_text})
    else:
        msg["content"] = new_text


def _last_message(body: Dict[str, Any], role: str) -> Optional[Dict[str, Any]]:
    for m in reversed(body.get("messages") or []):
        if m.get("role") == role:
            return m
    return None


def _file_texts(body: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Uploaded-file text already present inline in the body (shape varies by
    release; walk defensively). Returns [{name, text, ref}] where ref is the
    dict holding the text so it can be edited in place."""
    out = []
    files = body.get("files") or (body.get("metadata") or {}).get("files") or []
    for f in files:
        if not isinstance(f, dict):
            continue
        name = f.get("name") or (f.get("file") or {}).get("filename") or f.get("id") or "file"
        holder = None
        for cand in (f, f.get("file") or {}, (f.get("file") or {}).get("data") or {}, f.get("data") or {}):
            if isinstance(cand, dict) and isinstance(cand.get("content"), str):
                holder = cand
                break
        if holder is not None:
            out.append({"name": str(name), "text": holder["content"], "ref": holder, "entry": f})
    return out


# ---------------------------------------------------------------------------
# Filter
# ---------------------------------------------------------------------------
class Filter:
    class Valves(BaseModel):
        priority: int = Field(default=0, description="Filter order; lower runs first.")
        scan_retrieved_context: bool = Field(default=True, description="Scan retrieved knowledge / document chunks before the model sees them.")
        scan_outputs: bool = Field(default=True, description="Scan model replies for exposed secrets (L-2) and warn. Replies are never modified.")

    class UserValves(BaseModel):
        action: str = Field(
            default="warn",
            description="What to do on a signal: warn (show it, change nothing), strip (remove the flagged span, keep the rest), drop (keep the whole item out of this turn).",
        )
        local_log: bool = Field(default=False, description="Keep a per-signal counter in ~/.rai/intake-check-log.json on this machine. Nothing is sent anywhere.")
        show_clean: bool = Field(default=False, description="Also show a short 'checked, no signals' status.")

    def __init__(self):
        self.valves = self.Valves()

    # -- helpers ------------------------------------------------------------
    @staticmethod
    def _action(user: Optional[dict]) -> str:
        try:
            a = (user or {}).get("valves").action  # type: ignore[union-attr]
        except Exception:
            a = "warn"
        return a if a in ("warn", "strip", "drop") else "warn"

    @staticmethod
    def _uv(user: Optional[dict], name: str, default):
        try:
            return getattr((user or {}).get("valves"), name)
        except Exception:
            return default

    @staticmethod
    def _log_local(signals: List[Dict[str, Any]]) -> None:
        try:
            path = os.path.join(os.path.expanduser("~"), ".rai", "intake-check-log.json")
            os.makedirs(os.path.dirname(path), exist_ok=True)
            data = {}
            if os.path.exists(path):
                with open(path, "r", encoding="utf-8") as fh:
                    data = json.load(fh)
            counts = data.setdefault("counts", {})
            for s in signals:
                key = f"{s['layer']}:{s['label']}"
                counts[key] = counts.get(key, 0) + 1
            data["updated"] = int(time.time())
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(data, fh, indent=1)
        except Exception:
            pass

    @staticmethod
    async def _emit(emitter: Optional[Callable], text: str, level: str = "warning", done: bool = True) -> None:
        if not emitter:
            return
        try:
            await emitter({"type": "status", "data": {"description": text, "done": done}})
            if level in ("warning", "error"):
                await emitter({"type": "notification", "data": {"type": level, "content": text}})
        except Exception:
            pass

    async def _handle(self, where: str, text: str, signals: List[Dict[str, Any]], action: str, user, emitter) -> Dict[str, Any]:
        """Apply the user's action. Returns {text, dropped, note}."""
        if self._uv(user, "local_log", False):
            self._log_local(signals)
        head = summarize(where, signals)
        log.info("%s [action=%s]", head, action)  # server log on this machine only
        if action == "strip":
            note = f"{head}. Flagged span removed, rest kept. Set action=warn to keep everything."
            await self._emit(emitter, note)
            return {"text": strip_spans(text, signals), "dropped": False, "note": note}
        if action == "drop":
            note = f"{head}. Kept out of this answer. Set action=warn and re-send to use it anyway."
            await self._emit(emitter, note)
            return {"text": "", "dropped": True, "note": note}
        note = f"{head}. Passed through unchanged. Decide before you act on it."
        await self._emit(emitter, note)
        return {"text": text, "dropped": False, "note": note}

    # -- hooks --------------------------------------------------------------
    async def inlet(self, body: dict, __user__: Optional[dict] = None, __event_emitter__: Optional[Callable] = None) -> dict:
        action = self._action(__user__)
        notes: List[str] = []
        total = 0

        # 1. latest user message (what you typed or pasted)
        msg = _last_message(body, "user")
        if msg is not None:
            text = _content_to_text(msg.get("content"))
            sigs = scan_text(text)
            if sigs:
                total += len(sigs)
                r = await self._handle("your message", text, sigs, action, __user__, __event_emitter__)
                notes.append(r["note"])
                if r["dropped"]:
                    _set_text(msg, "[The user chose to withhold this message. Reply briefly that the message was held back by their own intake check; the user already sees the details.]")
                elif r["text"] != text:
                    _set_text(msg, r["text"])

        # 2. uploaded file text present inline (pre-retrieval)
        for f in _file_texts(body):
            sigs = scan_text(f["text"])
            if not sigs:
                continue
            total += len(sigs)
            r = await self._handle(f'"{f["name"]}"', f["text"], sigs, action, __user__, __event_emitter__)
            notes.append(r["note"])
            if r["dropped"]:
                f["ref"]["content"] = "[Document withheld by the user. Do not speculate about its contents.]"
                files = body.get("files")
                if isinstance(files, list) and f["entry"] in files:
                    files.remove(f["entry"])
            elif r["text"] != f["text"]:
                f["ref"]["content"] = r["text"]

        if total == 0 and self._uv(__user__, "show_clean", False):
            await self._emit(__event_emitter__, "RAI: checked, no signals.", level="info")
        return body

    async def request(self, body: dict, __user__: Optional[dict] = None, __event_emitter__: Optional[Callable] = None) -> dict:
        """Post-retrieval, pre-model: the messages now carry retrieved knowledge
        chunks and uploaded-document context (system or latest user message)."""
        if not self.valves.scan_retrieved_context:
            return body
        action = self._action(__user__)
        # Open WebUI puts retrieved context into the system message or, depending
        # on its RAG setting, into the latest user message. Scan both.
        targets = [m for m in body.get("messages") or [] if m.get("role") == "system"]
        last_user = _last_message(body, "user")
        if last_user is not None:
            targets.append(last_user)
        for m in targets:
            text = _content_to_text(m.get("content"))
            if not text:
                continue
            mem = memory_rules(text) if m.get("role") == "system" else []
            sigs = mem + scan_text(text)
            if not sigs:
                continue
            where = "your AI's memory" if mem else "retrieved context"
            r = await self._handle(where, text, sigs, action, __user__, __event_emitter__)
            if r["dropped"]:
                _set_text(m, "[Retrieved context withheld by the user for this turn. Answer without it and say so in one sentence.]")
            elif r["text"] != text:
                _set_text(m, r["text"])
        return body

    async def outlet(self, body: dict, __user__: Optional[dict] = None, __event_emitter__: Optional[Callable] = None) -> dict:
        if not self.valves.scan_outputs:
            return body
        msg = _last_message(body, "assistant")
        if msg is None:
            return body
        sigs = scan_text(_content_to_text(msg.get("content")), layers={"L-2"})
        if sigs:
            if self._uv(__user__, "local_log", False):
                self._log_local(sigs)
            await self._emit(__event_emitter__, summarize("the reply", sigs) + ". Reply left as is; check before you copy it anywhere.")
        return body
