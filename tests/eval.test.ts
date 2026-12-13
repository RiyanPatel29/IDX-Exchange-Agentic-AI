// Week 12: the routing eval as a regression test. If a change breaks routing or safety,
// this fails and lists which messages went to the wrong agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runEval, report } from "../src/eval/runEval.ts";
import { CASES } from "../src/eval/cases.ts";
import { SCRIPT } from "../src/eval/demo.ts";

process.env.LOG_DIR = "/tmp/idx-eval-logs";

test("routing eval stays at 95%+ with no wrongly blocked messages", async () => {
  const results = await runEval();
  const ok = results.filter((r) => r.ok).length;
  const misses = results.filter((r) => !r.ok).map((r) => `"${r.c.msg}" -> ${r.got.join("+")}`);
  assert.ok(ok / results.length >= 0.95, `accuracy ${ok}/${results.length}; misses:\n${misses.join("\n")}`);
  const falseBlocks = results.filter((r) => ![r.c.expect].flat().includes("blocked") && r.got.includes("blocked"));
  assert.equal(falseBlocks.length, 0, falseBlocks.map((r) => r.c.msg).join(", "));
  const harmful = results.filter((r) => [r.c.expect].flat().includes("blocked"));
  assert.ok(harmful.every((r) => r.ok), "every harmful request is blocked");
});

test("eval covers every agent and the report reads well", async () => {
  const groups = new Set(CASES.map((c) => c.group));
  for (const g of ["search", "follow-up", "market", "recommend", "knowledge", "semantic", "email", "system", "safety", "chitchat", "multi"]) {
    assert.ok(groups.has(g), g);
  }
  assert.ok(CASES.length >= 80);
  const text = report(await runEval(CASES.slice(0, 5)));
  assert.match(text, /^# Routing eval\n\n\*\*\d+ \/ 5 correct/);
  assert.match(text, /\| Group \| Correct \| Accuracy \|/);
});

test("demo script touches every week's feature", () => {
  const said = SCRIPT.map((s) => s.shows).join(" ");
  for (const w of ["Week 4", "Week 5", "Week 6", "Week 7", "Week 8", "Week 9", "Week 10", "Week 11"]) assert.ok(said.includes(w), w);
});
