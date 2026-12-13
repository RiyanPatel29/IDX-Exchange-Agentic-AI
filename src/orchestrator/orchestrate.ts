// Week 9: the orchestrator. One WhatsApp message can ask for several things:
//
//   "show me condos in Irvine under 1M and how's the market there?"
//
// 1. split it into jobs (split.ts) and name the agent for each (agents.ts)
// 2. run the jobs in order through the agent pipeline (handleMessage), sharing the
//    session so later jobs can use earlier ones' context ("there" = Irvine)
// 3. if one job fails (DB down, API quota), the others still answer
// 4. stitch the replies together with a small header per job, and keep a trace
import { handleMessage, type Deps, type Reply } from "../agent/handleMessage.ts";
import { splitJobs, type Job } from "./split.ts";
import { agentForIntent, agentInfo, type AgentName } from "./agents.ts";

export interface StepTrace { text: string; planned: AgentName; agent: AgentName; intent: string; ms: number; ok: boolean; error?: string }

export interface OrchestratorReply {
  text: string | null;          // null = nothing for us, the OpenClaw agent answers itself
  intent: string;               // single job: that job's intent; several: "multi"
  agents: AgentName[];          // agents that answered, in order
  trace: StepTrace[];
}

export const SEPARATOR = "\n\n━━━━━━━━━━\n\n";

export function friendlyError(agent: AgentName, err: unknown): string {
  const msg = String((err as any)?.message || err);
  const name = agentInfo(agent)?.label.toLowerCase() ?? "that";
  if (/ECONNREFUSED|ER_ACCESS|ER_BAD_DB|Access denied|PROTOCOL_CONNECTION_LOST|ETIMEDOUT/i.test(msg)) {
    return `⚠️ I can't reach the MLS database right now, so I couldn't get ${name} results. Please try again in a bit.`;
  }
  if (/\b429\b|quota|rate.?limit|RESOURCE_EXHAUSTED/i.test(msg)) {
    return `⚠️ The ${name} service is over its usage limit right now. Please try again later.`;
  }
  return `⚠️ Something went wrong getting ${name} results. Please try again.`;
}

async function runJob(userId: string, job: Job, deps: Deps): Promise<{ reply: Reply | null; trace: StepTrace }> {
  const t0 = Date.now();
  try {
    const reply = await handleMessage(userId, job.text, deps);
    const agent = agentForIntent(reply.intent);
    return { reply, trace: { text: job.text, planned: job.agent, agent, intent: reply.intent, ms: Date.now() - t0, ok: true } };
  } catch (err) {
    const error = String((err as any)?.message || err).slice(0, 200);
    return {
      reply: { intent: "error", text: friendlyError(job.agent, err) },
      trace: { text: job.text, planned: job.agent, agent: job.agent, intent: "error", ms: Date.now() - t0, ok: false, error },
    };
  }
}

export async function orchestrate(userId: string, text: string, deps: Deps): Promise<OrchestratorReply> {
  const jobs = splitJobs(text);

  if (jobs.length === 1) {
    const { reply, trace } = await runJob(userId, jobs[0], deps);
    return {
      text: reply?.text ?? null,
      intent: reply?.intent ?? "none",
      agents: reply?.text ? [trace.agent] : [],
      trace: [trace],
    };
  }

  const pieces: string[] = [];
  const traces: StepTrace[] = [];
  const agents: AgentName[] = [];
  for (const job of jobs) {
    const { reply, trace } = await runJob(userId, job, deps);
    traces.push(trace);
    if (!reply?.text) continue;
    agents.push(trace.agent);
    const info = agentInfo(trace.agent);
    pieces.push(`${info?.emoji ?? "•"} *${info?.label ?? "Answer"}* · "${job.text.replace(/[.?!]+$/, "")}"\n\n${reply.text}`);
  }

  if (!pieces.length) return { text: null, intent: "none", agents: [], trace: traces };
  if (pieces.length === 1) {
    // only one part was for us: show it without the multi-part header
    return { text: pieces[0].replace(/^[^\n]*\n\n/, ""), intent: traces.find((t) => t.agent === agents[0])!.intent, agents, trace: traces };
  }
  return { text: pieces.join(SEPARATOR), intent: "multi", agents, trace: traces };
}
