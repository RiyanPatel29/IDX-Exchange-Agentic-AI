// Week 10: the full pipeline for one incoming WhatsApp message.
//
//   clean input -> built-in commands -> rate limit -> orchestrator (Week 9)
//   -> WhatsApp formatting -> split long replies -> privacy-safe log
//
// Week 11 adds the safety check in front of the orchestrator (email approvals live in the
// email agent, which the orchestrator reaches like any other agent).
import { orchestrate } from "../orchestrator/orchestrate.ts";
import type { Deps } from "./handleMessage.ts";
import { cleanInput, toWhatsApp, splitMessage } from "../whatsapp/text.ts";
import { parseCommand, helpText, aboutText } from "../whatsapp/commands.ts";
import { limitMessage, type RateLimiter } from "../whatsapp/rateLimit.ts";
import { makeEntry, type Logger } from "../whatsapp/logger.ts";
import { checkSafety } from "../safety/guard.ts";

export interface AssistantDeps extends Deps {
  limiter?: RateLimiter;
  logger?: Logger;
}

export interface AssistantReply {
  parts: string[];        // messages to send, in order (empty = not for us)
  intent: string;
  agents: string[];
}

export async function assistant(userId: string, raw: unknown, deps: AssistantDeps): Promise<AssistantReply> {
  const t0 = Date.now();
  const input = cleanInput(raw);
  const finish = async (text: string | null, intent: string, agents: string[], steps: any[] = []): Promise<AssistantReply> => {
    const parts = text ? splitMessage(toWhatsApp(text)) : [];
    await deps.logger?.log(makeEntry(userId, input.text, {
      intent, agents, steps, ms: Date.now() - t0, outChars: parts.join("").length, parts: parts.length,
    }));
    return { parts, intent, agents };
  };

  if (input.empty) return finish(null, "none", []);

  // Rate limit first, so even "help" spam is capped
  if (deps.limiter) {
    const lim = await deps.limiter.hit(userId);
    if (!lim.ok) return finish(limitMessage(lim), "rate_limited", ["system"]);
  }

  let text = input.text;
  const cmd = parseCommand(text);
  if (cmd?.kind === "help") return finish(helpText(cmd.greeting), "help", ["system"]);
  if (cmd?.kind === "about") return finish(aboutText(), "help", ["system"]);
  if (cmd?.kind === "rewrite") text = cmd.to;

  // Week 11: safety rules before any agent or database sees the message
  const safety = checkSafety(text);
  if (safety.action === "block") {
    return finish(safety.reply, "blocked", ["system"], [{ agent: "system", intent: `blocked:${safety.kind}`, ms: 0, ok: true }]);
  }

  const r = await orchestrate(userId, text, deps);
  let out = r.text;
  if (out && safety.note) out = `${out}\n\n${safety.note}`;
  if (out && input.truncated) out = `_(Your message was long, so I only read the first part.)_\n\n${out}`;
  return finish(out, r.intent, r.agents, r.trace.map((s) => ({ agent: s.agent, intent: s.intent, ms: s.ms, ok: s.ok, error: s.error })));
}
