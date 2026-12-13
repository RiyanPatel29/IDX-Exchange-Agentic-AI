# Week 9: Multi-Agent Orchestration

**Goal:** one WhatsApp message can ask for several things. The orchestrator splits it into jobs, sends each job to the right specialist agent, passes context between them, and returns one combined reply.

```
You: show me condos in Irvine under 1.3M and how's the market there?

🏠 *Listings* · "show me condos in Irvine under 1.3M"
Found 3 active listings (Condominium, in Irvine, under $1,300,000). ...
━━━━━━━━━━
📊 *Market* · "how's the market there"
📊 *Irvine condominium market, last 12 months* ...
```

"There" became Irvine condos because the market job ran after the search job and read the same session.

## The agents

| Agent | Built in | Handles |
|---|---|---|
| 🏠 Listings | Weeks 2-4 | search, refine, more, details, sort |
| 📊 Market | Week 5 | market reports, city comparisons |
| ✨ Description search | Week 6 | "quiet street with a big backyard" |
| 🎯 Picks | Week 7 | recommendations, likes, "homes like #2" |
| 📚 Knowledge | Week 8 | terms, schema, how the bot works |
| ✉️ Email | Week 11 | draft-then-approve emails |

The registry lives in `src/orchestrator/agents.ts` (name, label, emoji, examples). The same list feeds the WhatsApp help menu (Week 10).

## How it works

```mermaid
flowchart LR
    M[message] --> SP[split into jobs<br/>max 3]
    SP --> C1[classify job 1] & C2[classify job 2]
    C1 --> J1[run job 1<br/>handleMessage]
    J1 -->|session saved:<br/>city, type, results| J2[run job 2<br/>handleMessage]
    C2 --> J2
    J1 & J2 --> ST[stitch replies<br/>header per job]
    J1 -. error .-> E1[friendly error<br/>for that job only]
    ST --> R[WhatsApp reply + trace]
```

1. **Split** (`split.ts`): cut at sentence breaks, ", also", "; then", and "and" / "also" / "plus" followed by a new request word (how, what, show, recommend, compare, email...).
2. **Classify** (`agents.ts`): each piece gets an agent with the same detectors the agents use (recommend phrases, market words, knowledge questions, search filters, descriptive words).
3. **Keep or undo the split**: the split is only kept if every piece is a real request on its own, and the pieces aren't all the same kind (except knowledge, where "what is escrow and what is a contingency" is two questions). So "3 bed condos in Irvine and Tustin", "compare Irvine and Tustin" and "I like #2 and #4" stay one job.
4. **Run in order** with the same user session, so later jobs can use earlier context.
5. **Isolate failures**: if one job throws (MySQL down, API over quota), that part gets a plain-English error and the other parts still answer. Internal details (hosts, ports, stack traces) never reach the user.
6. **Stitch**: one job is passed straight through. Several get an emoji header each, separated by a line. Parts that aren't for us ("thanks!") are dropped. If nothing was for us, the reply is `NOT_A_PROPERTY_REQUEST` and the OpenClaw agent answers itself.
7. **Trace**: every job records planned agent, actual agent, intent, time and errors. `npm run -s chat -- --trace "..."` prints it, and Week 10 writes it to the privacy-safe log.

## Why rules instead of asking the LLM to route?

- The OpenClaw agent (Gemini or Claude) already decides *whether* to call our skill. Inside the skill, routing with rules is instant, free, works when the model is over quota, and is fully testable. Week 12's eval measures how accurate it is.
- The split is conservative: when in doubt, it treats the message as one job, which is how it behaved before Week 9.

## Run it

```bash
npm run -s chat -- --user me --trace "show me condos in Irvine under 1.3M and how's the market there?"
npm run -s chat -- --user me --trace "what does DOM mean? also best deals in Tustin"
npm run -s chat -- --user me --json "find 3 bed homes in Irvine, also recommend some in Tustin"
```

## Tests

`tests/orchestrator.test.ts` (11 tests): classification of 12 message types, intent-to-agent mapping, splitting mixed messages, not splitting single requests that contain "and", the 3-job cap, shared context between jobs, pass-through for single jobs, failure isolation without leaking internals, and partial "for us" messages.
