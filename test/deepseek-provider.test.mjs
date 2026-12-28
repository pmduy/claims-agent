// DeepSeek provider without network: a fake chat function stands in for the HTTP call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { callDeepSeekStructured } from "../src/lib/providers/deepseek.mjs";
import { extractOffline } from "../src/lib/providers/offline.mjs";
import { extractPrompt } from "../src/lib/prompts.mjs";
import { getClaim, loadPolicy } from "../src/lib/data.mjs";
import { ClaimExtraction } from "../src/lib/schema.mjs";
import { triageClaim } from "../src/lib/triage.mjs";

const claim = getClaim("CLM-004");
const policy = loadPolicy(claim.policy_id);
const prompt = extractPrompt(claim, policy);
const good = JSON.stringify(extractOffline(claim, policy));
const reply = (text, finish = "stop") => ({ ok: true, text, finish, usage: { prompt_tokens: 10, completion_tokens: 5 }, model: "fake" });

test("valid JSON on the first try is accepted", async () => {
  const seen = [];
  const r = await callDeepSeekStructured({ prompt, schema: ClaimExtraction, chatFn: async (m) => (seen.push(m), reply(good)) });
  assert.equal(r.ok, true);
  assert.equal(r.repaired, false);
  assert.match(seen[0][0].content, /JSON Schema/); // JSON mode needs the schema and the word json in the prompt
});

test("schema-invalid reply gets one repair round with the errors", async () => {
  const calls = [];
  const r = await callDeepSeekStructured({ prompt, schema: ClaimExtraction, chatFn: async (m) => { calls.push(structuredClone(m)); return reply(calls.length === 1 ? '{"status":"ok"}' : good); } });
  assert.equal(r.ok, true);
  assert.equal(r.repaired, true);
  assert.match(calls[1].at(-1).content, /không khớp schema/);
});

test("still invalid after repair, truncated output and HTTP errors fail cleanly", async () => {
  assert.equal((await callDeepSeekStructured({ prompt, schema: ClaimExtraction, chatFn: async () => reply("not json") })).reason, "schema_invalid_after_repair");
  assert.equal((await callDeepSeekStructured({ prompt, schema: ClaimExtraction, chatFn: async () => reply(good, "length") })).reason, "finish_length");
  assert.equal((await callDeepSeekStructured({ prompt, schema: ClaimExtraction, chatFn: async () => ({ ok: false, reason: "http_401" }) })).reason, "http_401");
});

test("no key: no network call, and triage degrades to offline without fast-track", async () => {
  const saved = process.env.DEEPSEEK_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
  try {
    const r = await triageClaim("CLM-004", { provider: "deepseek" });
    assert.equal(r.degraded.from, "deepseek");
    assert.match(r.degraded.reason, /no_credentials/);
    assert.equal(r.route, "adjuster_review");
  } finally {
    if (saved !== undefined) process.env.DEEPSEEK_API_KEY = saved;
  }
});

// ---- model per task ----
import { makeDeepseek } from "../src/lib/providers/deepseek.mjs";
import { checkExtraction } from "../src/lib/rules.mjs";
import { coverageOffline } from "../src/lib/providers/offline.mjs";

const models = { fast: "deepseek-flash", pro: "deepseek-v4-pro" };
const recorder = (answer) => {
  const used = [];
  return { used, chatFn: async (m, o) => { used.push(o.model); return answer(o.model, used.length); } };
};

test("extract uses the fast model, coverage uses the pro model", async () => {
  const { used, chatFn } = recorder(() => reply(good));
  const ds = makeDeepseek({ chatFn, models });
  const ex = await ds.extract(claim, policy);
  assert.equal(ex.ok, true);
  assert.equal(ex.escalated, false);
  const rc = checkExtraction(ex.data, { claim, policy });
  const covJson = JSON.stringify(coverageOffline(claim, policy, ex.data, rc));
  const cov = await makeDeepseek({ chatFn: async (m, o) => (used.push(o.model), reply(covJson)), models }).coverage(claim, policy, ex.data, policy.clauses, rc);
  assert.equal(cov.ok, true);
  assert.deepEqual(used, ["deepseek-flash", "deepseek-v4-pro"]);
});

test("flash failing validation twice escalates to pro", async () => {
  const { used, chatFn } = recorder((model) => reply(model === "deepseek-flash" ? "{}" : good));
  const ex = await makeDeepseek({ chatFn, models }).extract(claim, policy);
  assert.equal(ex.ok, true);
  assert.equal(ex.escalated, true);
  assert.equal(ex.model, "deepseek-v4-pro");
  assert.deepEqual(used, ["deepseek-flash", "deepseek-flash", "deepseek-v4-pro"]);
});

test("flash abstaining gets a second read from pro; pro failing keeps flash's answer", async () => {
  const abstain = JSON.stringify({ ...JSON.parse(good), status: "insufficient_evidence" });
  const a = recorder((model) => reply(model === "deepseek-flash" ? abstain : good));
  const up = await makeDeepseek({ chatFn: a.chatFn, models }).extract(claim, policy);
  assert.equal(up.data.status, "ok");
  assert.deepEqual(a.used, ["deepseek-flash", "deepseek-v4-pro"]);
  const b = recorder((model) => (model === "deepseek-flash" ? reply(abstain) : { ok: false, reason: "timeout" }));
  const kept = await makeDeepseek({ chatFn: b.chatFn, models }).extract(claim, policy);
  assert.equal(kept.ok, true);
  assert.equal(kept.data.status, "insufficient_evidence");
  assert.equal(kept.escalation_failed, "timeout");
});

test("auth errors are not escalated (a stronger model cannot fix a bad key)", async () => {
  const { used, chatFn } = recorder(() => ({ ok: false, reason: "http_401" }));
  const ex = await makeDeepseek({ chatFn, models }).extract(claim, policy);
  assert.equal(ex.ok, false);
  assert.deepEqual(used, ["deepseek-flash"]);
});
