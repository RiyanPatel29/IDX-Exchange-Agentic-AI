# Week 8: RAG Pipeline (knowledge questions)

**Goal:** answer questions about real estate terms and the MLS data itself ("what does months of supply mean?", "which column has bedrooms?") from our own documents, with a source on every answer.

## What it answers from

| Source | Where | What |
|---|---|---|
| Schema annotations | `knowledge/schema-rets-property.md`, `knowledge/schema-california-sold.md` | Every column the assistant uses, what it means, data-quality rules, how to join the tables. This is also the capstone's schema annotation document. |
| RESO / Trestle notes | `knowledge/reso-trestle-field-notes.md` | RESO Data Dictionary, Trestle, legacy L_ names ↔ RESO names, StandardStatus, IDX display rules |
| Real estate primer | `knowledge/real-estate-primer.md` | $/sqft, median vs average, DOM, sale-to-list, months of supply, comps, HOA, escrow, pre-approval, fair housing |
| Assistant guide | `knowledge/assistant-guide.md` | What the bot can do, commands, how picks are scored, data limits, privacy |
| Market summaries (Week 5) | `data/knowledge-generated/market-<city>.md` | Made from the DB by `npm run rag:market-docs`. Aggregates only, gitignored because they're derived from MLS data. |

To add knowledge, drop a `.md` file in `knowledge/`. No code change needed.

## How it works

```mermaid
flowchart LR
    Q[question] --> R{knowledge question?<br/>no city in it}
    R -->|no| O[other agents]
    R -->|yes| K[BM25 keyword search]
    R -->|yes, if index built| E[embed question<br/>Gemini / OpenAI]
    E --> V[(data/rag vectors)]
    K & V --> F[reciprocal rank fusion]
    F --> C{confident?}
    C -->|no| N[NOT_A_PROPERTY_REQUEST<br/>agent answers itself]
    C -->|yes| X[quote best sentences<br/>+ 📚 source]
```

1. **Chunking** (`src/rag/chunk.ts`): split each doc by headings, keep the heading path ("Real estate data primer › Months of supply"), cap chunks at ~900 characters, never cut a bullet in half.
2. **Keyword search** (`src/rag/bm25.ts`): BM25 with light stemming and real-estate short forms (DOM → days on market, HOA, $/sqft, comps). Always on, no API, no quota.
3. **Meaning search** (optional): `npm run rag:index -- --embed` embeds all chunks with the Week 6 provider. Results are merged with keywords using reciprocal rank fusion. If the embedding API fails (quota), keyword search still answers.
4. **Confidence gate**: only answer when the best chunk is a strong match (BM25 ≥ 2 and at least half the question's words appear in the docs, or cosine ≥ 0.6). Otherwise the agent answers normally, so it never pretends the docs say something they don't.
5. **Answer** (`src/rag/answer.ts`): extractive. It quotes the most relevant sentences or bullets of the best chunk (plus one runner-up from another doc only if it's nearly as strong), max ~700 characters, then a 📚 Source line. Definitions are quoted from the top of their section. No LLM call, so no made-up facts and no quota use.

## Run it

```bash
npm run -s ask -- "what does months of supply mean?"
npm run -s ask -- "which column has bedrooms?" --hits      # show retrieved chunks and scores
npm run rag:market-docs                                     # top 10 cities, or --cities "Irvine,Tustin"
npm run rag:index                                           # list docs and chunks
npm run rag:index -- --embed                                # optional meaning index (uses embedding quota once)
npm run -s chat -- --user me "what is escrow?"
```

## Example

```
You: what does months of supply mean?

Active listings divided by homes sold per month. It estimates how long the current
inventory would take to sell with no new listings. A common rule of thumb: under 3
months is a seller's market, 3 to 6 months is balanced, over 6 months is a buyer's market.

📚 Source: Real estate data primer › Months of supply (inventory)
```

## Tests

`tests/rag.test.ts` (13 tests): chunking, stemming, BM25 ranking, confident vs off-topic answers, the real `knowledge/` folder answering 7 core questions with the right source, meaning search plus API-failure fallback, routing, generated market docs (no addresses leak), and a chat conversation.

## Known limits

- Answers are quotes, not rewritten prose. The skill lets the OpenClaw agent rephrase, but only from the quoted text.
- City-specific numbers ("median condo price in Tustin") go to the live market agent (Week 5) instead of the generated summaries, which may be older.
- The handbook's "Data Analyst Primer" wasn't in the repo, so `real-estate-primer.md` covers the same ground. Drop the original into `knowledge/` if the mentor shares it.
