// Week 4 entry point for OpenClaw: one message in, one reply out, with memory per user.
//
//   npm run -s chat -- --user "+15551234567" "3 bed condos in Irvine under 1.5M"
//   npm run -s chat -- --user "+15551234567" "only ones with a pool"
//   npm run -s chat -- --user "+15551234567" "more"
//   npm run -s chat -- --user "+15551234567" "tell me about #2"
//   npm run -s chat -- --user me --session      (print the saved session, for debugging)
//   npm run -s chat -- --user me --reset
//   npm run -s chat -- --user me --trace "condos in Irvine and how's the market there"   (Week 9: show which agents ran)
//
// If the message isn't a property request, it prints NOT_A_PROPERTY_REQUEST so the
// agent knows to answer the user itself.
import { assistant, type AssistantDeps } from "./assistant.ts";
import { FileRateLimiter } from "../whatsapp/rateLimit.ts";
import { FileLogger } from "../whatsapp/logger.ts";
import { liveMailer } from "../email/mailer.ts";
import { getListingsByIds } from "../db/listings.ts";
import { FileSessionStore } from "../session/sessionStore.ts";
import { searchActiveListings, getListingById, getSoldComps } from "../db/listings.ts";
import { getMarketReport } from "../market/marketStats.ts";
import { liveSemantic } from "../semantic/semanticDeps.ts";
import { liveRecDeps } from "../recommend/recommend.ts";
import { loadKnowledgeBase } from "../rag/ragDeps.ts";
import { closePool } from "../db/pool.ts";

function parseArgs(argv: string[]) {
  const words: string[] = [];
  const o = { user: process.env.IDX_USER || "me", reset: false, session: false, json: false, trace: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--user") o.user = argv[++i] ?? "me";
    else if (a === "--reset") o.reset = true;
    else if (a === "--session") o.session = true;
    else if (a === "--json") o.json = true;
    else if (a === "--trace") o.trace = true;
    else words.push(a);
  }
  return { text: words.join(" ").trim(), o };
}

export function defaultDeps(): AssistantDeps {
  return {
    limiter: new FileRateLimiter(),                           // Week 10
    logger: new FileLogger(),                                 // Week 10
    store: new FileSessionStore(),
    search: searchActiveListings,
    getListing: getListingById,
    market: getMarketReport,                                  // Week 5
    recentSales: (city, opts) => getSoldComps(city, opts),    // Week 5
    rec: liveRecDeps(),                                       // Week 7
    kb: loadKnowledgeBase,                                    // Week 8
    email: {                                                  // Week 11
      mailer: liveMailer(),
      byIds: getListingsByIds,
      ownerEmail: process.env.OWNER_EMAIL || process.env.EMAIL_USER || null,
      ownerName: process.env.OWNER_NAME || null,
      dailyLimit: Number(process.env.EMAIL_DAILY_LIMIT || 10),
    },
    semantic: liveSemantic(),                                 // Week 6 (undefined until the index is built)
  };
}

async function main() {
  const { text, o } = parseArgs(process.argv.slice(2));
  const deps = defaultDeps();

  if (o.session) { console.log(JSON.stringify(await deps.store.get(o.user), null, 2)); return; }
  if (o.reset) { await deps.store.clear(o.user); console.log("Session cleared."); return; }
  if (!text) {
    console.error('Usage: npm run -s chat -- --user "<sender id>" "<message>"');
    process.exit(1);
  }

  // Week 10: full WhatsApp pipeline (clean input, commands, rate limit, orchestrator, formatting, log)
  const reply = await assistant(o.user, text, deps);
  if (o.json) { console.log(JSON.stringify(reply, null, 2)); return; }
  if (o.trace) console.error(`[${reply.agents.join(", ") || "none"}] ${reply.intent}`);
  console.log(reply.parts.length ? reply.parts.join("\n\n") : "NOT_A_PROPERTY_REQUEST");
}

main()
  .catch((err) => {
    const msg = String(err?.message || err);
    if (/ECONNREFUSED|Access denied|ER_ACCESS|ER_BAD_DB/i.test(msg)) {
      console.error("Can't reach the MLS database. Check MySQL is running (sudo systemctl start mysql) and .env settings.");
    } else {
      console.error("Something went wrong:", msg);
    }
    process.exitCode = 1;
  })
  .finally(closePool);
