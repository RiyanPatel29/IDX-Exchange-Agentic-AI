// Week 10: "why isn't WhatsApp replying?" in one command.
//
//   npm run health
//
// Checks everything the assistant needs and prints the fix for anything that's off.
// Never prints secrets: only whether a key is set.
import "dotenv/config";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { access, mkdir, constants } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { query, closePool } from "../db/pool.ts";
import { VectorStore } from "../semantic/vectorStore.ts";
import { KnowledgeBase, RAG_INDEX_DIR } from "../rag/knowledgeBase.ts";

export type Status = "ok" | "warn" | "fail";
export interface Check { name: string; status: Status; detail: string; fix?: string }

const ICON: Record<Status, string> = { ok: "✅", warn: "⚠️ ", fail: "❌" };

export function formatChecks(checks: Check[]): string {
  const lines = checks.map((c) => `${ICON[c.status]} ${c.name}: ${c.detail}${c.fix ? `\n     → ${c.fix}` : ""}`);
  const fails = checks.filter((c) => c.status === "fail").length;
  const warns = checks.filter((c) => c.status === "warn").length;
  lines.push("", fails ? `${fails} problem(s) to fix before WhatsApp will work.` : warns ? `Working, with ${warns} thing(s) worth a look.` : "Everything looks good.");
  return lines.join("\n");
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

async function checkDb(): Promise<Check[]> {
  try {
    const [a] = await query<{ n: number }>("SELECT COUNT(*) AS n FROM rets_property WHERE L_Status = 'Active' OR StandardStatus = 'Active'", []);
    const [s] = await query<{ n: number }>("SELECT COUNT(*) AS n FROM california_sold", []);
    return [{ name: "MySQL", status: "ok", detail: `${Number(a.n).toLocaleString("en-US")} active listings, ${Number(s.n).toLocaleString("en-US")} sales` }];
  } catch (e: any) {
    const msg = String(e?.message || e);
    const fix = /ECONNREFUSED/.test(msg) ? "sudo systemctl start mysql"
      : /Access denied|ER_ACCESS/.test(msg) ? "check MYSQL_USER / MYSQL_PASSWORD in .env"
      : /ER_BAD_DB|Unknown database/.test(msg) ? "check MYSQL_DATABASE in .env (idx_exchange)"
      : "check MySQL and the .env settings";
    return [{ name: "MySQL", status: "fail", detail: msg.split("\n")[0].replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, "<host>").slice(0, 120), fix }];
  }
}

async function checkGateway(): Promise<Check> {
  const port = process.env.OPENCLAW_GATEWAY_PORT || "18789";
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    await fetch(`http://127.0.0.1:${port}/`, { signal: ctrl.signal });
    clearTimeout(t);
    return { name: "OpenClaw gateway", status: "ok", detail: `listening on 127.0.0.1:${port}` };
  } catch {
    return { name: "OpenClaw gateway", status: "fail", detail: `nothing on 127.0.0.1:${port}`,
      fix: "openclaw gateway restart, wait ~20s, then openclaw gateway status" };
  }
}

function checkSkill(): Check {
  const repoSkill = path.resolve("skills/idx-assistant/SKILL.md");
  const installed = path.join(os.homedir(), ".openclaw/workspace/skills/idx-assistant/SKILL.md");
  const old = path.join(os.homedir(), ".openclaw/workspace/skills/property-search");
  if (!existsSync(installed)) {
    return { name: "Skill", status: "fail", detail: "idx-assistant isn't installed in OpenClaw",
      fix: "cp -r skills/idx-assistant ~/.openclaw/workspace/skills/ && openclaw gateway restart" };
  }
  if (existsSync(repoSkill) && sha(readFileSync(repoSkill, "utf8")) !== sha(readFileSync(installed, "utf8"))) {
    return { name: "Skill", status: "warn", detail: "installed idx-assistant is older than the repo's",
      fix: "cp -r skills/idx-assistant ~/.openclaw/workspace/skills/ && openclaw gateway restart" };
  }
  if (existsSync(old)) {
    return { name: "Skill", status: "warn", detail: "old property-search skill is still installed and may compete",
      fix: "rm -rf ~/.openclaw/workspace/skills/property-search && openclaw gateway restart" };
  }
  return { name: "Skill", status: "ok", detail: "idx-assistant installed and up to date" };
}

function checkKeys(): Check[] {
  const has = (k: string) => Boolean(process.env[k] && !/\.\.\.|your_|^sk-\.\.\.$/.test(process.env[k]!));
  const out: Check[] = [];
  const provider = (process.env.EMBEDDING_PROVIDER || "gemini").toLowerCase();
  const key = provider === "openai" ? "OPENAI_API_KEY" : "GEMINI_API_KEY";
  out.push(has(key)
    ? { name: "Embedding key", status: "ok", detail: `${key} is set (${provider})` }
    : { name: "Embedding key", status: "warn", detail: `${key} not set in the project .env (only needed for description search)`,
        fix: provider === "openai" ? "add OPENAI_API_KEY to .env" : "grep GEMINI_API_KEY ~/.openclaw/.env >> .env" });
  out.push(has("EMAIL_USER") && has("EMAIL_PASSWORD")
    ? { name: "Email", status: "ok", detail: `Gmail sending set up for ${String(process.env.EMAIL_USER).replace(/^(.).*(@.*)$/, "$1***$2")}` }
    : { name: "Email", status: "warn", detail: "EMAIL_USER / EMAIL_PASSWORD not set: approved emails are saved to data/outbox instead of sent",
        fix: "add a Gmail App Password to .env (Google Account > Security > App passwords)" });
  return out;
}

async function checkFiles(): Promise<Check[]> {
  const out: Check[] = [];
  try {
    const dir = path.resolve(process.env.SESSION_DIR || "data/sessions");
    await mkdir(dir, { recursive: true });
    await access(dir, constants.W_OK);
    out.push({ name: "Session storage", status: "ok", detail: `writable (${readdirSync(dir).length} saved sessions)` });
  } catch {
    out.push({ name: "Session storage", status: "fail", detail: "data/sessions isn't writable", fix: "run from the project folder: cd ~/idx-openclaw-assistant" });
  }
  const kb = await KnowledgeBase.load();
  const generated = kb.docNames.filter((d) => d.startsWith("market-")).length;
  out.push(kb.chunks.length
    ? { name: "Knowledge base", status: generated ? "ok" : "warn", detail: `${kb.docNames.length} docs, ${kb.chunks.length} chunks${generated ? `, ${generated} market summaries` : ""}`,
        ...(generated ? {} : { fix: "npm run rag:market-docs (adds city market summaries)" }) }
    : { name: "Knowledge base", status: "fail", detail: "no docs found in knowledge/", fix: "run from the project folder" });
  out.push(VectorStore.exists()
    ? { name: "Description index", status: "ok", detail: "built (description search is on)" }
    : { name: "Description index", status: "warn", detail: "not built, so descriptive requests use normal search", fix: "npm run embed:index -- --city Irvine" });
  out.push(VectorStore.exists(RAG_INDEX_DIR())
    ? { name: "Knowledge meaning index", status: "ok", detail: "built" }
    : { name: "Knowledge meaning index", status: "ok", detail: "not built (keyword search is enough; optional: npm run rag:index -- --embed)" });
  return out;
}

// WSL shuts down when no Ubuntu window is open, which stops the gateway
function checkWsl(): Check | null {
  if (!/microsoft/i.test(os.release())) return null;
  try {
    const users = readdirSync("/mnt/c/Users").filter((u) => !/^(Public|Default|All Users|Default User)$/.test(u));
    for (const u of users) {
      const f = `/mnt/c/Users/${u}/.wslconfig`;
      if (existsSync(f) && /vmIdleTimeout\s*=\s*-1/.test(readFileSync(f, "utf8"))) {
        return { name: "WSL stays awake", status: "ok", detail: "vmIdleTimeout=-1 is set" };
      }
    }
  } catch { /* can't read Windows side */ }
  return { name: "WSL stays awake", status: "warn", detail: "WSL may shut down when Ubuntu is closed, which stops WhatsApp replies",
    fix: "add vmIdleTimeout=-1 under [wsl2] in C:\\Users\\<you>\\.wslconfig, then wsl --shutdown in PowerShell" };
}

export async function runChecks(): Promise<Check[]> {
  const checks: Check[] = [];
  checks.push(existsSync(".env")
    ? { name: ".env", status: "ok", detail: "found" }
    : { name: ".env", status: "fail", detail: "missing in this folder", fix: "cd ~/idx-openclaw-assistant (or cp .env.example .env and fill it in)" });
  checks.push(...(await checkDb()));
  checks.push(await checkGateway());
  checks.push(checkSkill());
  checks.push(...checkKeys());
  checks.push(...(await checkFiles()));
  const wsl = checkWsl();
  if (wsl) checks.push(wsl);
  return checks;
}

if (process.argv[1]?.endsWith("health.ts")) {
  runChecks()
    .then((c) => { console.log(formatChecks(c)); if (c.some((x) => x.status === "fail")) process.exitCode = 1; })
    .catch((e) => { console.error("Health check failed:", String(e?.message || e)); process.exitCode = 1; })
    .finally(closePool);
}
