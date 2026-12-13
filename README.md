# IDX Multi-Agent Real Estate Assistant

Multi-agent AI assistant built on [OpenClaw](https://github.com/openclaw/openclaw) for IDX Exchange. It answers California real estate questions over WhatsApp using two real MLS tables: `rets_property` (55K active listings) and `california_sold` (98K sold comps): search with memory, market stats, description search, recommendations, knowledge answers, mixed requests, and email drafts you approve. Works with Gemini or Claude via OpenClaw.

**Start here: [Capstone summary](docs/CAPSTONE.md)** · [Architecture](docs/ARCHITECTURE.md) · [Eval results](docs/EVAL_RESULTS.md)

Built by Riyan · IDX Exchange Agentic AI Engineering Intern, Fall 2026

![Architecture](docs/diagrams/architecture.png)

## Progress

| Week | Module | Status | Deliverable |
|---|---|---|---|
| 0 | Environment Setup | Done | [Setup guide](docs/WEEK0_SETUP.md), [data notes](docs/DATA_NOTES.md), `scripts/import_db.sh`, `scripts/verify_db.py`, `scripts/verify_keys.py` |
| 1 | Architecture Fundamentals | Done | [Architecture doc + workflow diagram](docs/ARCHITECTURE.md) |
| 2 | NL Property Search | Done | [Week 2 doc](docs/WEEK2_NL_SEARCH.md), `src/search/parsePropertyQuery.ts`, 17 passing tests, `skills/property-query-parser` |
| 3 | Database Integration | Done | [Week 3 doc](docs/WEEK3_DB_INTEGRATION.md), `src/db/`, `npm run search`, `npm run comps`, 28 unit + 6 DB tests, `skills/property-search` |
| 4 | Conversational Agent | Done | [Week 4 doc](docs/WEEK4_SESSION_MEMORY.md), `src/session/`, `src/agent/`, `npm run chat` (more / refine / details / new city / reset), `skills/idx-assistant` |
| 5 | Market Analytics | Done | [Week 5 doc](docs/WEEK5_MARKET_STATS.md), `src/market/`, `npm run market` (medians, $/sqft, DOM, sale-to-list, inventory, trend, compare) |
| 6 | Embeddings & Vector Search | Done | [Week 6 doc](docs/WEEK6_SEMANTIC_SEARCH.md), `src/semantic/`, `npm run embed:index`, `npm run semantic` (Gemini or OpenAI embeddings, hybrid SQL + vector ranking) |
| 7 | Recommendation Engine | Done | [Week 7 doc](docs/WEEK7_RECOMMENDATIONS.md), `src/recommend/`, `npm run recommend` (fit + value vs sold comps + freshness + likes, "homes like #2", explanations) |
| 8 | RAG Pipeline | Done | [Week 8 doc](docs/WEEK8_RAG.md), `knowledge/`, `src/rag/`, `npm run ask`, `npm run rag:index`, `npm run rag:market-docs` (BM25 + optional embeddings, cited answers) |
| 9 | Multi-Agent Orchestration | Done | [Week 9 doc](docs/WEEK9_ORCHESTRATOR.md), `src/orchestrator/` (split mixed messages into jobs, route each to a specialist, shared context, failure isolation, `--trace`) |
| 10 | WhatsApp Layer | Done | [Week 10 doc](docs/WEEK10_WHATSAPP.md), `src/whatsapp/`, `src/agent/assistant.ts` (help menu, shortcuts, input cleanup, message splitting, rate limits, privacy-safe logs), `npm run health` |
| 11 | Email Agents & Safety | Done | [Week 11 doc](docs/WEEK11_EMAIL_SAFETY.md), `src/email/` (draft-then-approve, Gmail SMTP or outbox, caps, audit log), `src/safety/` (fair housing, data export, injection, private info, advice note) |
| 12 | Capstone Demo | Done | [Capstone doc](docs/CAPSTONE.md), [eval results](docs/EVAL_RESULTS.md), `npm run eval` (86 labeled messages), `npm run demo` (scripted end-to-end conversation) |

## Repo layout

```
docs/            setup guide, architecture doc, diagrams
scripts/         import + verification scripts
skills/          OpenClaw skills (copy into ~/.openclaw/workspace/skills/)
src/tools/       Week 1 example tool
src/search/      Week 2 parser + search CLIs
src/db/          Week 3 MySQL pool, parameterized queries, property cards
src/session/     Week 4 per-user session memory + follow-up rules
src/agent/       message pipeline: assistant.ts (Week 10), handleMessage.ts (Weeks 4-11), chat CLI
src/market/      Week 5 market stats
src/semantic/    Week 6 embeddings, vector store, hybrid search
src/recommend/   Week 7 recommendation engine (scoring, likes, similar homes)
src/rag/         Week 8 knowledge base: chunking, BM25 + embeddings, cited answers
src/orchestrator/ Week 9 router: splits mixed messages, runs each specialist, stitches replies
src/whatsapp/     Week 10 WhatsApp layer: input cleanup, commands, splitting, rate limit, logs, health check
src/email/       Week 11 email agent: drafts, approval, Gmail SMTP or data/outbox, audit
src/safety/      Week 11 safety rules checked before any agent runs
src/eval/        Week 12 routing eval cases, eval runner, demo script
knowledge/       Week 8 docs the assistant answers from (schema notes, RESO/Trestle, primer, guide)
                 (the two schema files are the schema annotation document)
tests/           unit tests (npm test) and DB tests (npm run test:db)
sql/             DB/user setup (MLS dumps go in data/, which is gitignored)
```

## Quick start

See [docs/WEEK0_SETUP.md](docs/WEEK0_SETUP.md). Short version (WSL Ubuntu):

```bash
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # fill in keys (Anthropic + MySQL)
bash scripts/create_db_user.sh  # DB + user, password read from .env
bash scripts/import_db.sh       # imports data/*.sql in fast mode
python scripts/verify_db.py
python scripts/verify_keys.py
npm install -g openclaw@latest && openclaw onboard --install-daemon   # Anthropic key + WhatsApp QR
```

Day to day:

```bash
npm run health        # Week 10: checks MySQL, gateway, skill, keys, indexes, WSL; prints fixes
npm install
npm test && npm run test:db
npm run -s chat -- --user me "3 bed condos in Irvine under 1.5M"
npm run -s chat -- --user me "how's the Irvine condo market?"
npm run -s chat -- --user me "best deals in Irvine under 1.5M"
npm run -s ask -- "what does months of supply mean?"
npm run eval          # Week 12: routing accuracy on 86 labeled messages
npm run demo          # Week 12: scripted end-to-end conversation on your data
npm run embed:index -- --city Irvine && npm run -s chat -- --user me "quiet street with a big backyard in Irvine"
cp -r skills/idx-assistant ~/.openclaw/workspace/skills/
```

## Safety

- Secrets live only in `.env` (gitignored). Never commit keys or MLS dumps.
- All SQL is parameterized, max 50 rows per query.
- Emails are draft-then-approve, never sent automatically.
