// Week 11: the email agent. Draft first, send only after an explicit "send".
//
//   "email me my favorites"                         -> draft to OWNER_EMAIL with liked homes
//   "send these to jane@example.com"                -> draft with the homes on screen
//   "email #2 to jane@example.com"                  -> draft with one home
//   "email jane@example.com asking for a showing of #2" -> showing request draft
//   "change subject to Homes for Saturday"          -> edit the draft
//   "send" / "yes, send it"                         -> sends (or saves to data/outbox)
//   "cancel"                                        -> discards
//
// Safety: never sends without "send"; drafts expire after 30 minutes; max 3 recipients,
// only addresses the user typed (or their own OWNER_EMAIL); max 10 homes per email;
// max 10 emails a day per user; subject lines can't inject headers; audit log of every send.
import type { ListingRow } from "../db/listings.ts";
import type { SessionState } from "../session/sessionStore.ts";
import { prettyType } from "../db/format.ts";
import { isEmail, maskEmail, safeHeader, type Mailer } from "./mailer.ts";
import { refsIn } from "../recommend/recIntent.ts";

export interface EmailDeps {
  mailer: Mailer;
  byIds: (ids: string[]) => Promise<ListingRow[]>;
  ownerEmail?: string | null;   // who "me" is (OWNER_EMAIL, falls back to EMAIL_USER)
  ownerName?: string | null;
  dailyLimit?: number;
  now?: () => number;
}

export interface PendingEmail {
  kind: "listings" | "showing";
  to: string[];
  subject: string;
  body: string;
  listingIds: string[];
  createdAt: number;
}

export const DRAFT_TTL_MS = 30 * 60_000;
export const MAX_HOMES = 10;
const DEFAULT_DAILY = 10;

export type EmailAction =
  | { kind: "send" } | { kind: "cancel" } | { kind: "subject"; subject: string } | { kind: "set_to"; to: string[] }
  | { kind: "new"; what: "favorites" | "results" | "refs" | "showing"; refs: (number | "this")[]; to: string[]; toMe: boolean };

const EMAILS_IN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}/g;

export function parseEmailAction(text: string, hasPending: boolean): EmailAction | null {
  const t = text.trim();
  if (hasPending) {
    if (/^\s*(send|send it|send now|yes|yes,? send( it)?|yep,? send( it)?|confirm|go ahead|ok,? send( it)?|looks good,? send( it)?)\s*[.!]*\s*$/i.test(t)) return { kind: "send" };
    if (/^\s*(cancel|discard|don'?t send|delete|never ?mind|no|nope|stop|scrap)(\s+(it|that|this|the (email|draft)|draft|email))?\s*[.!]*\s*$/i.test(t)) return { kind: "cancel" };
    const sub = t.match(/^\s*(?:change|set|make|update)\s+(?:the\s+)?subject\s*(?:line\s*)?(?:to|:)\s*["']?([\s\S]+?)["']?\s*$/i);
    if (sub) return { kind: "subject", subject: sub[1] };
    const onlyAddrs = t.replace(EMAILS_IN, "").replace(/\b(to|and|send|it|please|cc)\b|[,;\s]/gi, "");
    const addrs = t.match(EMAILS_IN) ?? [];
    if (addrs.length && !onlyAddrs) return { kind: "set_to", to: addrs };
  }
  if (!/\b(e-?mail|send|draft|write|forward|share)\b/i.test(t)) return null;
  // anything that looks like an attempt at an address but isn't valid gets reported, not ignored
  const atTokens = t.match(/\S+@\S*/g)?.map((x) => x.replace(/[.,;:!?)]+$/, "")) ?? [];
  const to = atTokens.length ? atTokens : [];
  const toMe = /\b(e-?mail|send|forward)\s+(it\s+|them\s+|these\s+|those\s+)?(to\s+)?(me|myself)\b|\bto\s+(me|myself)\b|\bmy (inbox|email)\b/i.test(t);
  const refs = refsIn(t.replace(EMAILS_IN, "")).filter((r) => r !== "this" || /\b(this|that)\s+one\b/i.test(t));
  if (/\b(showing|tour|viewing|visit|see (it|the (home|house|place|condo)))\b/i.test(t)) {
    return { kind: "new", what: "showing", refs, to, toMe };
  }
  if (/\b(favou?rites|liked|likes|saved|shortlist)\b/i.test(t)) return { kind: "new", what: "favorites", refs: [], to, toMe };
  if (refs.length) return { kind: "new", what: "refs", refs, to, toMe };
  if (/\b(these|those|them|results|this list|the list|the homes|the listings|my picks|the picks)\b/i.test(t)) return { kind: "new", what: "results", refs: [], to, toMe };
  if (/\b(e-?mail|draft)\b/i.test(t) && (to.length || toMe)) return { kind: "new", what: "results", refs: [], to, toMe };
  return null;
}

// ---------- building drafts ----------

const money = (n: number | null | undefined) => (n ? `$${Math.round(Number(n)).toLocaleString("en-US")}` : "price n/a");

export function listingLine(l: ListingRow, n: number): string {
  const bits = [money(l.price), l.beds != null ? `${l.beds} bd` : null, l.baths != null ? `${l.baths} ba` : null,
    l.sqft ? `${Number(l.sqft).toLocaleString("en-US")} sqft` : null, l.type ? prettyType(l.type) : null].filter(Boolean).join(" · ");
  return `${n}. ${l.L_Address ?? "Address n/a"}, ${l.L_City ?? ""} ${l.L_Zip ?? ""}\n   ${bits}\n   MLS# ${l.L_DisplayId ?? l.L_ListingID}${l.LO1_OrganizationName ? ` · Listed by ${l.LO1_OrganizationName}` : ""}`;
}

const FOOTER = "Listing details come from an IDX data snapshot and may have changed. Please confirm with the listing agent.";

export function draftListings(homes: ListingRow[], title: string, ownerName?: string | null): { subject: string; body: string } {
  const list = homes.slice(0, MAX_HOMES);
  const cities = [...new Set(list.map((l) => l.L_City).filter(Boolean))];
  const subject = `${list.length} ${list.length === 1 ? "home" : "homes"}${cities.length === 1 ? ` in ${cities[0]}` : ""}: ${title}`;
  const body = [
    "Hi,", "", `Here ${list.length === 1 ? "is the home" : `are the ${list.length} homes`} I wanted to share:`, "",
    ...list.map((l, i) => listingLine(l, i + 1)), "",
    ...(ownerName ? [`- ${ownerName}`, ""] : []),
    FOOTER,
  ].join("\n");
  return { subject, body };
}

export function draftShowing(l: ListingRow, ownerName?: string | null): { subject: string; body: string } {
  const where = `${l.L_Address ?? "the home"}${l.L_City ? `, ${l.L_City}` : ""}`;
  const agent = [l.LA1_UserFirstName, l.LA1_UserLastName].filter(Boolean).join(" ");
  const body = [
    agent ? `Hi ${l.LA1_UserFirstName},` : "Hello,", "",
    `I'm interested in ${where} (MLS# ${l.L_DisplayId ?? l.L_ListingID}, listed at ${money(l.price)}) and would like to schedule a showing.`,
    "Could you let me know some times that work, and whether it's still available?", "",
    "Thank you,", ...(ownerName ? [ownerName] : []), "",
    FOOTER,
  ].join("\n");
  return { subject: `Showing request: ${where}`, body };
}

export function preview(p: PendingEmail): string {
  const to = p.to.length ? p.to.join(", ") : "(who should I send it to?)";
  const ask = p.to.length
    ? `Reply *send* to send it, *cancel* to discard it, or "change subject to ...".`
    : `Reply with the email address to send it to, or *cancel*.`;
  return `✉️ *Draft email* (not sent yet)\n\nTo: ${to}\nSubject: ${p.subject}\n\n${p.body}\n\n${ask}`;
}

// ---------- the agent ----------

function today(now: number) { return new Date(now).toISOString().slice(0, 10); }

export async function runEmailAction(s: SessionState, a: EmailAction, deps: EmailDeps): Promise<{ intent: string; text: string }> {
  const now = deps.now?.() ?? Date.now();
  const pending = s.pendingEmail && now - s.pendingEmail.createdAt < DRAFT_TTL_MS ? s.pendingEmail : null;
  if (s.pendingEmail && !pending) s.pendingEmail = null;

  switch (a.kind) {
    case "cancel":
      s.pendingEmail = null;
      return { intent: "email_cancel", text: "🗑 Draft discarded. Nothing was sent." };

    case "subject":
      if (!pending) return { intent: "email_need", text: "There's no draft to change. Try \"email me my favorites\"." };
      pending.subject = safeHeader(a.subject) || pending.subject;
      return { intent: "email_draft", text: preview(pending) };

    case "set_to": {
      if (!pending) return { intent: "email_need", text: "There's no draft waiting. Try \"email me my favorites\"." };
      const bad = a.to.filter((x) => !isEmail(x));
      if (bad.length) return { intent: "email_need", text: `"${bad[0]}" doesn't look like an email address. Please check it.` };
      pending.to = [...new Set(a.to.map((x) => x.toLowerCase()))].slice(0, 3);
      pending.createdAt = now;
      return { intent: "email_draft", text: preview(pending) };
    }

    case "send": {
      if (!pending) return { intent: "email_need", text: "There's no draft to send (drafts expire after 30 minutes). Ask me to draft it again." };
      if (!pending.to.length) return { intent: "email_need", text: "Who should I send it to? Reply with an email address." };
      const limit = deps.dailyLimit ?? DEFAULT_DAILY;
      const count = s.emailDay === today(now) ? s.emailCount : 0;
      if (count >= limit) return { intent: "email_need", text: `You've reached today's limit of ${limit} emails. The draft is kept for 30 minutes; try again tomorrow.` };
      const res = await deps.mailer.send({ to: pending.to, subject: pending.subject, text: pending.body });
      s.emailDay = today(now);
      s.emailCount = count + 1;
      s.pendingEmail = null;
      const who = pending.to.map(maskEmail).join(", ");
      return res.mode === "sent"
        ? { intent: "email_sent", text: `✅ Sent to ${who}.` }
        : { intent: "email_sent", text: `📁 Email sending isn't set up, so I saved it instead of sending (${res.where ?? "data/outbox"}). Add a Gmail App Password to .env to send for real.` };
    }

    case "new": {
      // recipients: what they typed, plus "me"
      const to = [...a.to];
      if (a.toMe) {
        if (deps.ownerEmail && isEmail(deps.ownerEmail)) to.push(deps.ownerEmail);
      }
      const bad = to.filter((x) => !isEmail(x));
      if (bad.length) return { intent: "email_need", text: `"${bad[0]}" doesn't look like an email address. Please check it.` };
      if (to.length > 3) return { intent: "email_need", text: "I can send to at most 3 people at once." };

      // which homes
      let ids: string[] = [];
      if (a.what === "favorites") ids = s.liked.slice(0, MAX_HOMES);
      else if (a.what === "results") ids = s.lastResultIds.slice(0, MAX_HOMES);
      else {
        for (const r of a.refs) {
          const id = r === "this" ? s.lastDetailId : s.lastResultIds[r - s.lastResultStart];
          if (id) ids.push(id);
        }
      }
      if (!ids.length) {
        const why = a.what === "favorites" ? "You haven't liked any homes yet. Say \"I like #2\" on a result first."
          : s.lastResultIds.length ? `I can only see #${s.lastResultStart}-#${s.lastResultStart + s.lastResultIds.length - 1}. Which one?`
          : "Search for homes first, then ask me to email them.";
        return { intent: "email_need", text: why };
      }
      const rows = await deps.byIds([...new Set(ids)]);
      const byId = new Map(rows.map((r) => [String(r.L_ListingID), r]));
      const homes = ids.map((id) => byId.get(id)).filter((r): r is ListingRow => Boolean(r));
      if (!homes.length) return { intent: "email_need", text: "Those homes aren't available anymore, so there's nothing to email." };

      const d = a.what === "showing" ? draftShowing(homes[0], deps.ownerName)
        : draftListings(homes, a.what === "favorites" ? "my favorites" : "listings", deps.ownerName);
      s.pendingEmail = {
        kind: a.what === "showing" ? "showing" : "listings",
        to: [...new Set(to.map((x) => x.toLowerCase()))],
        subject: safeHeader(d.subject), body: d.body, listingIds: homes.map((h) => String(h.L_ListingID)), createdAt: now,
      };
      let text = preview(s.pendingEmail);
      if (a.toMe && !deps.ownerEmail) text += `\n\n(To use "email me", set OWNER_EMAIL in .env.)`;
      if (a.what === "showing") text += `\n\n(I don't have agents' email addresses in the data, so ${to.length ? "check the address is right" : "add the agent's email"}.)`;
      return { intent: "email_draft", text };
    }
  }
}
