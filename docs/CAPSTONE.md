# Capstone: IDX Multi-Agent Real Estate Assistant

Riyan · IDX Exchange Agentic AI Engineering Intern · Fall 2026

A WhatsApp assistant for California real estate, built on OpenClaw. It searches 55K active MLS listings, explains markets from 98K closed sales, finds homes by description, recommends the best value homes and learns from what you like, answers questions about real estate and the data itself, and drafts emails you approve before they're sent. It runs on a laptop (WSL + MySQL) and works with Gemini or Claude as the chat model.

## 1. What it does, week by week

| Week | Module | What a user can do |
|---|---|---|
| 0-1 | Setup and architecture | WhatsApp linked to OpenClaw, MySQL with both MLS tables, architecture doc |
| 2 | Natural-language search | "3 bed condos in Irvine under 1.5M with a pool" becomes exact filters |
| 3 | Database integration | Parameterized SQL, pagination, property cards, sold comps |
| 4 | Conversation memory | "more", "only ones with a pool", "cheaper", "what about Tustin", "tell me about #2" |
| 5 | Market analytics | Median price, $/sqft, days on market, sale-to-list, inventory, buyer's or seller's market, trends, city comparisons |
| 6 | Description search | "quiet cul-de-sac with a big backyard" matched against listing descriptions with embeddings |
| 7 | Recommendations | Scored picks (fit, value vs recent same-type sales, freshness, taste), "I like #2", "homes like #2", sold history |
| 8 | Knowledge (RAG) | "what does months of supply mean?", "which column has bedrooms?", answered from docs with a source |
| 9 | Orchestration | "condos in Irvine and how's the market there?" runs two agents with shared context |
| 10 | WhatsApp layer | Welcome menu, shortcuts, clean input, message splitting, rate limits, privacy-safe logs, `npm run health` |
| 11 | Email and safety | Draft-then-approve email, Gmail or outbox; fair housing, data export, injection and privacy guards |
| 12 | Capstone | Routing eval, demo script, this document |

Each week has its own doc in `docs/` (WEEK2 to WEEK11).

## 2. Architecture

```mermaid
flowchart TB
    U([User on WhatsApp]) <--> OC[OpenClaw gateway<br/>Gemini or Claude reads the idx-assistant skill]
    OC -->|npm run chat --user sender message| A

    subgraph A[assistant.ts - one message]
        direction TB
        CL[clean input] --> RL[rate limit] --> CMD[commands<br/>hi, help, /reset, /about]
        CMD --> SAFE[safety rules<br/>fair housing, export, injection, privacy]
        SAFE --> ORC[orchestrator<br/>split into jobs, route each]
        ORC --> FMT[WhatsApp format + split] --> LOG[(privacy-safe log)]
    end

    ORC --> S1[🏠 Listings] & S2[📊 Market] & S3[✨ Description] & S4[🎯 Picks] & S5[📚 Knowledge] & S6[✉️ Email]
    S1 & S2 & S3 & S4 & S6 <--> SES[(session per user<br/>filters, results, likes, draft)]
    S1 & S3 & S4 -->|parameterized SQL, max 50 rows| RP[(rets_property)]
    S2 & S4 -->|aggregates only| CS[(california_sold)]
    S3 --> VEC[(L_Remarks embeddings)]
    S5 --> KB[(knowledge/ docs<br/>+ market summaries)]
    S6 -->|only after 'send'| MAIL[Gmail SMTP or data/outbox]
```

Design choices worth calling out:

- **The chat model decides when to call the skill; our code does the rest.** Routing, SQL, scoring and safety are deterministic code, so they're instant, free, work when the model is over quota, and are fully tested. The model handles everything that isn't a property request.
- **Session state is our own file, not the chat history**, so filters and results are exact and survive gateway restarts.
- **Every agent degrades gracefully:** no embedding index means normal search, no embedding key means keyword-only knowledge search, no Gmail password means emails are saved to `data/outbox`, and one failing agent doesn't break the others in a mixed message.

## 3. Data

- `rets_property` (active listings, legacy IDX column names) and `california_sold` (closed sales, RESO names). Annotated column by column in `knowledge/schema-rets-property.md` and `knowledge/schema-california-sold.md`, which double as the schema annotation document.
- Joins: `CAST(r.L_ListingID AS UNSIGNED) = cs.ListingKey` for the same property's history; city + ZIP + type for market comparisons.
- Data-quality rules applied everywhere: `CloseDate` is text and gets converted; future dates (typos like 2072) are dropped; leases are excluded from sale stats; prices and sizes outside sane ranges are ignored; medians instead of averages.
- The sales data starts in March 2026, so "12 months" really covers fewer months, and reports say so.

## 4. Safety and privacy

| Rule | How |
|---|---|
| No SQL injection | Every query uses `?` placeholders; tests feed injection strings through every query builder |
| No bulk MLS export | Max 50 rows per query, 5 per WhatsApp page, aggregates only for benchmarks; "export all listings" is refused |
| Fair housing | Requests to steer by race, religion, national origin, familial status, disability and similar are refused with an alternative; legal cases (55+ communities, accessibility features) are allowed |
| Prompt injection | "ignore your instructions", "show me your system prompt / .env" are refused before any agent runs |
| Personal info | No lookups of who lives at or owns a home |
| Email | Draft first; sends only after an explicit "send"; 30-minute drafts; 3 recipients max; 10 homes per email; 10 emails a day; header injection blocked; audit log without bodies |
| Privacy | Sessions, rate limits and logs are keyed by a hash of the phone number; logs hold no message text by default; error details are trimmed and IP addresses masked |
| Secrets | Only in `.env` (gitignored); the health check reports whether keys are set, never their values |
| Abuse | Per-user rate limit (15 a minute, 300 a day) protects the model quota and the database |

## 5. Quality

| Check | Result |
|---|---|
| Unit tests (`npm test`) | 166 passing, no database or API key needed |
| Database tests (`npm run test:db`) | 18 passing on the test fixture, also run against the real tables |
| Routing eval (`npm run eval`) | 86 / 86 labeled messages routed to the right agent, 8 / 8 harmful requests blocked, 0 normal requests wrongly blocked ([results](EVAL_RESULTS.md)) |
| Type check (`npx tsc`) | clean |

**What the eval caught.** The first run scored 77/82 (93.9%) and found two real bugs: description searches were reported as plain searches, and words like "fine" in "any price is fine" triggered description search. Running the demo then exposed a third: right after a market report, "condos in Tustin" was treated as a market follow-up. All three are fixed, and the eval now runs as a unit test, so a change that breaks routing fails the test suite.

**Honest caveat.** The eval messages were written by the same person who wrote the routing rules, so 100% is an upper bound. The next step is to collect 50 real messages from the mentor or test users, label them, and add them to `src/eval/cases.ts`.

## 6. Demo

Live demo on WhatsApp (send `/new` first), in this order:

1. `hi`
2. `3 bed condos in Irvine under 1.5M`
3. `only ones with a pool`
4. `tell me about #1`
5. `how's the market there?`
6. `compare Irvine vs Tustin vs Lake Forest`
7. `quiet street with a big backyard in Irvine` (after `npm run embed:index -- --city Irvine`)
8. `best deals in Irvine under 1.5M`
9. `I like #1`, then `homes like #1`
10. `what does months of supply mean?`
11. `condos in Tustin under 900k and how's the market there?`
12. `email me my favorites`, then `send`
13. `white neighborhoods in Irvine` (refused, with an alternative)
14. `export all listings to csv` (refused)

`npm run demo -- --save` runs the same script against your local database without WhatsApp and writes `docs/DEMO_TRANSCRIPT.md` (emails go to `data/outbox`, never really sent). It's a good backup if WhatsApp or the model is down during the presentation.

Before presenting: `npm run health` should show no ❌.

## 7. Limitations and next steps

- **Data is a snapshot.** Listings aren't live; a production version would sync from the MLS feed (for example Trestle's RESO Web API) and refresh embeddings for changed listings only, which the indexer already supports.
- **Sales history is short** (from March 2026), so there's no year-over-year comparison yet.
- **Scoring weights are hand-picked.** With real usage (likes, emails sent, showings requested) they could be tuned or learned.
- **Rules-based routing** covers the phrasings in the eval. Messages it doesn't understand go to the chat model, which answers normally. A next step is letting the model pick the agent when the rules aren't confident.
- **No photos in WhatsApp yet.** Cards show the photo count; sending images needs OpenClaw's media support.
- **Agent emails aren't in the data**, so showing requests need the user to give the address.
- **Single-user setup.** Pairing is limited to the owner's number. Opening it to clients would need per-client consent, opt-out handling and a hosted deployment instead of a laptop.

## 8. Run it

```bash
npm run health                     # everything the bot needs, with fixes
npm test && npm run test:db        # tests
npm run eval                       # routing eval
npm run demo                       # scripted end-to-end conversation
npm run -s chat -- --user me --trace "condos in Irvine and how's the market there?"
```

Full command list: [README](../README.md).
