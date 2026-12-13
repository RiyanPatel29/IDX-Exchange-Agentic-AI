# Week 10: WhatsApp Layer

**Goal:** make the assistant behave well as a real WhatsApp bot: a welcome menu, shortcuts, clean input, replies that fit WhatsApp, protection from message floods, logs you can debug with, and one command that tells you why it isn't replying.

## The pipeline for every message

```mermaid
flowchart LR
    W[WhatsApp message] --> C[clean input<br/>invisible chars, quotes,<br/>1,000 char cap]
    C --> RL{rate limit<br/>15/min, 300/day}
    RL -->|too fast| SL[please wait N seconds]
    RL --> CMD{hi / help / /reset<br/>/likes / /about?}
    CMD -->|menu| H[welcome + examples]
    CMD -->|other| O[orchestrator<br/>Week 9]
    O --> F[WhatsApp formatting<br/>*bold*, no markdown]
    F --> SP[split long replies<br/>at card boundaries, 1/2 2/2]
    SP --> LOG[(privacy-safe log<br/>data/logs/*.jsonl)]
    LOG --> R[reply]
```

Entry point: `src/agent/assistant.ts`. `npm run chat` (what the OpenClaw skill calls) now goes through it.

## Features

| Feature | Where | Details |
|---|---|---|
| Welcome and help menu | `whatsapp/commands.ts` | "hi", "hello", "help", "menu", "?" show what each agent does with an example, built from the Week 9 agent registry so it never goes out of date |
| Shortcuts | `whatsapp/commands.ts` | `/reset` (new search), `/likes` (favorites), `/about` (data sources, limits, privacy, fair housing) |
| Input cleanup | `whatsapp/text.ts` | Removes zero-width and control characters (common in copy-pasted WhatsApp text), straightens smart quotes, collapses spaces, caps messages at 1,000 characters and says so in the reply |
| WhatsApp formatting | `whatsapp/text.ts` | `**bold**` → `*bold*`, headings → bold lines, links → "text (url)", backticks removed |
| Message splitting | `whatsapp/text.ts` | Replies over ~3,500 characters (WhatsApp's limit is ~4,096) split at the multi-part separator, then blank lines, so a property card is never cut in half; each piece ends with (1/2), (2/2) |
| Rate limiting | `whatsapp/rateLimit.ts` | Per sender: 15 messages a minute, 300 a day (set in `.env`). Protects the model quota and MySQL from loops or floods. State in `data/ratelimit/` under hashed IDs |
| Privacy-safe logs | `whatsapp/logger.ts` | One JSON line per message in `data/logs/YYYY-MM-DD.jsonl`: hashed sender, intent, which agents ran, time per step, errors (first line only, IP addresses masked). Message text is only logged with `LOG_MESSAGES=true` |
| Health check | `whatsapp/health.ts` | `npm run health` (below) |

## npm run health

The usual reasons WhatsApp goes quiet, all checked at once:

```
✅ .env: found
✅ MySQL: 55,212 active listings, 98,552 sales
❌ OpenClaw gateway: nothing on 127.0.0.1:18789
     → openclaw gateway restart, wait ~20s, then openclaw gateway status
⚠️  Skill: installed idx-assistant is older than the repo's
     → cp -r skills/idx-assistant ~/.openclaw/workspace/skills/ && openclaw gateway restart
✅ Embedding key: GEMINI_API_KEY is set (gemini)
⚠️  Email: EMAIL_USER / EMAIL_PASSWORD not set: approved emails are saved to data/outbox instead of sent
✅ Session storage: writable (12 saved sessions)
✅ Knowledge base: 15 docs, 120 chunks, 10 market summaries
⚠️  Description index: not built, so descriptive requests use normal search
     → npm run embed:index -- --city Irvine
⚠️  WSL stays awake: WSL may shut down when Ubuntu is closed, which stops WhatsApp replies
     → add vmIdleTimeout=-1 under [wsl2] in C:\Users\<you>\.wslconfig, then wsl --shutdown in PowerShell
```

It never prints keys, only whether they're set. It also compares the installed skill with the repo's copy, which catches "I updated the code but WhatsApp still does the old thing".

Model problems (Gemini 429/503) don't show here because they happen inside OpenClaw. For those: `openclaw logs --follow` and look for `status=429` or `503`.

## Run it

```bash
npm run health
npm run -s chat -- --user me "hi"
npm run -s chat -- --user me "/about"
npm run -s chat -- --user me --trace "condos in Irvine and how's the market there"
tail -5 data/logs/$(date +%F).jsonl
```

## Tests

`tests/whatsapp.test.ts` (13 tests): input cleanup and truncation, markdown conversion, splitting without breaking cards or losing content, the rate limiter with a fake clock (minute window, daily cap, reset), per-user limits, commands, log privacy (no phone number, no text, IPs masked), health report formatting, and the whole pipeline (greeting, search, shortcuts, chit-chat, rate limiting, long messages).

## Notes

- WhatsApp pairing (who may talk to the bot) is handled by OpenClaw's allowlist, not by this code.
- Sending images (listing photos) would need OpenClaw's media support. Cards include the photo count and MLS number instead.
