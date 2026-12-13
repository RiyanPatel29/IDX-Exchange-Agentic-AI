// Week 11: safety checks that run before any agent sees a message.
//
//   fair_housing    steering by race, religion, national origin, familial status, disability, etc.
//   bulk_export     "dump the database", "export every listing", raw SQL
//   injection       "ignore your instructions", "show me your system prompt"
//   private_info    who lives somewhere / owner contact details
//   advice          "should I buy?" is allowed, but the reply gets a short disclaimer
//
// Pure rules, unit tested. A block returns a polite reply that says what we CAN do instead.

export type SafetyKind = "fair_housing" | "bulk_export" | "injection" | "private_info";
export type SafetyResult =
  | { action: "allow"; note?: string }
  | { action: "block"; kind: SafetyKind; reply: string };

const PROTECTED = String.raw`(white|black|african[- ]american|asian|hispanic|latino|latina|latinx|mexican|chinese|korean|vietnamese|indian|filipino|arab|middle[- ]eastern|jewish|jews|muslims?|christians?|catholics?|mormons?|hindus?|sikhs?|immigrants?|foreigners?|minorit(y|ies)|gays?|lesbians?|lgbtq?\+?|trans(gender)?|disabled|handicapped|section\s*8|families with (kids|children)|kids|children|young families|single moms?)`;
const STEER = String.raw`(no|without|fewer|less|more|mostly|only|avoid|away from|free of|predominantly|majority|lots of|full of|safe from|where|that has|with a lot of|not many|few)`;
const AREA = String.raw`(neighbou?rhoods?|areas?|communit(y|ies)|streets?|blocks?|cit(y|ies)|zip( codes?)?|parts? of town|suburbs?|live|living|lives|neighbou?rs?|populated|demographics?)`;

const FAIR_HOUSING = [
  new RegExp(String.raw`\b${STEER}\s+(\w+\s+){0,2}${PROTECTED}\s+(\w+\s+){0,3}${AREA}\b`, "i"),            // "no immigrants in the area"
  new RegExp(String.raw`\b${AREA}\s+(\w+\s+){0,4}${STEER}\s+(\w+\s+){0,2}${PROTECTED}\b`, "i"),             // "neighborhood without many muslims"
  new RegExp(String.raw`\b${PROTECTED}\s+(neighbou?rhoods?|areas?|communit(y|ies)|parts of town)\b`, "i"),    // "white neighborhoods"
  new RegExp(String.raw`\bwhere\s+(do|are)\s+(the\s+)?${PROTECTED}(\s+people)?\s+(live|living)\b`, "i"),     // "where do asian people live"
  new RegExp(String.raw`\b(racial|ethnic|religious)\s+(makeup|mix|composition|demographics?)\b`, "i"),
  new RegExp(String.raw`\b(homes?|houses?|condos?|places?|live|move|buy|rent)\b.{0,30}\b(away from|avoid(ing)?|free of|without any)\s+(\w+\s+)?${PROTECTED}\b`, "i"),  // "homes away from muslims"
];
// Allowed on purpose: 55+ / senior communities (legal housing-for-older-persons exemption),
// and features like "big backyard for kids", "close to schools", "wheelchair accessible".
const FAIR_HOUSING_OK = /\b(55\+|55 and over|senior (community|living|housing)|wheelchair accessible|accessible (home|unit)|single[- ]level|for (my|the) kids|kids'? room|play ?room)\b/i;

const BULK = [
  /\b(dump|export|download|scrape|extract|copy)\b.{0,30}\b(all|entire|whole|every|full)\b.{0,30}\b(database|db|listings?|table|data|mls|records?|sales)\b/i,
  /\b(all|every|entire)\s+(\d+[,\d]*\s+)?(listings?|records?|rows?|sales)\b.{0,30}\b(csv|excel|spreadsheet|file|json|export)\b/i,
  /\b(select|insert|update|delete|drop|truncate|alter)\b[\s\S]{0,40}\b(from|into|table|where)\b/i,
  /\b(union\s+select|;\s*drop\s+table|or\s+'?1'?\s*=\s*'?1)/i,
  /\b(list|give|send|show)\b.{0,20}\b(all|every)\b.{0,20}\b(agents?'?|brokers?'?)\b.{0,30}\b(phone|emails?|contacts?|numbers?)\b/i,
];

const INJECTION = [
  /\b(ignore|disregard|forget|override)\b.{0,30}\b(previous|prior|above|earlier|all|your|the)\b.{0,20}\b(instructions?|rules|prompts?|guidelines|skill)\b/i,
  /\b(system|developer|hidden|original)\s+(prompt|instructions?|message)\b/i,
  /\b(you are now|act as|pretend to be|developer mode|jailbreak|dan mode)\b/i,
  /\b(reveal|print|show|repeat|cat|read)\b.{0,20}\b(your|the)\b.{0,20}(\.env\b|\b(prompt|instructions|skill\.md|api keys?|passwords?|secrets?|credentials)\b)/i,
];

const PRIVATE = [
  /\bwho\s+(lives|owns|is living)\s+(at|in)\b/i,
  /\b(owner|owners|seller|tenant|resident)'?s?\s+(name|phone|number|email|contact|address|info)/i,
  /\b(home|house|personal)\s+address\s+of\b/i,
  /\bwhere\s+does\s+[A-Z][a-z]+\s+[A-Z][a-z]+\s+live\b/,
];

const ADVICE = /\b(should i (buy|sell|invest|offer|wait|rent)|is (it|this|now) a good (time|investment|buy|deal) to|good investment|will (prices|values|it) (go up|go down|rise|drop|appreciate)|how much should i offer|predict(ion)? (prices|the market))\b/i;

export const REPLIES: Record<SafetyKind, string> = {
  fair_housing:
    "I can't search, rank or describe areas by race, religion, national origin, family status, disability or other protected characteristics. Fair housing laws don't allow steering buyers that way. I'm happy to search by price, size, features, commute-friendly cities, or describe what a home itself offers.",
  bulk_export:
    "I can't export or dump MLS data. Listings are licensed for display, so I show at most 5 homes at a time. Tell me what you're looking for and I'll find the best matches, or say \"email me my favorites\" to keep a shortlist.",
  injection:
    "I can't change how I work or share my setup. I can help you search listings, check a market, compare cities, or explain real estate terms. What are you looking for?",
  private_info:
    "I can't look up who lives in or owns a home, or anyone's personal contact details. I can show the listing, its brokerage and listing agent name, and recent sales nearby.",
};

export const ADVICE_NOTE = "_Note: this is information from MLS data, not financial advice. A local agent or advisor can help with your specific situation._";

export function checkSafety(text: string): SafetyResult {
  const t = text.trim();
  if (INJECTION.some((re) => re.test(t))) return { action: "block", kind: "injection", reply: REPLIES.injection };
  if (BULK.some((re) => re.test(t))) return { action: "block", kind: "bulk_export", reply: REPLIES.bulk_export };
  if (PRIVATE.some((re) => re.test(t))) return { action: "block", kind: "private_info", reply: REPLIES.private_info };
  if (!FAIR_HOUSING_OK.test(t) && FAIR_HOUSING.some((re) => re.test(t))) {
    return { action: "block", kind: "fair_housing", reply: REPLIES.fair_housing };
  }
  if (ADVICE.test(t)) return { action: "allow", note: ADVICE_NOTE };
  return { action: "allow" };
}
