// The real dependencies: MySQL, the session/rate-limit/log files, the knowledge base,
// the embedding index (if built) and the mailer. Used by npm run chat and npm run demo.
import type { AssistantDeps } from "./assistant.ts";
import { FileSessionStore } from "../session/sessionStore.ts";
import { searchActiveListings, getListingById, getSoldComps, getListingsByIds } from "../db/listings.ts";
import { getMarketReport } from "../market/marketStats.ts";
import { liveSemantic } from "../semantic/semanticDeps.ts";
import { liveRecDeps } from "../recommend/recommend.ts";
import { loadKnowledgeBase } from "../rag/ragDeps.ts";
import { FileRateLimiter } from "../whatsapp/rateLimit.ts";
import { FileLogger } from "../whatsapp/logger.ts";
import { liveMailer } from "../email/mailer.ts";

export function liveDeps(): AssistantDeps {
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

