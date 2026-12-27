import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../src/mcp/server.mjs";

const stateDir = mkdtempSync(path.join(tmpdir(), "claims-mcp-"));
process.env.CLAIMS_STATE_DIR = stateDir;

async function connect(opts) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer(opts).connect(a);
  const c = new Client({ name: "test", version: "0" });
  await c.connect(b);
  return c;
}
const text = (r) => r.content[0].text;
let triage, auditor, autoOnly, adjuster;
before(async () => {
  triage = await connect({ role: "triage_agent" });
  auditor = await connect({ role: "auditor" });
  autoOnly = await connect({ role: "triage_agent", scope: "auto" });
  adjuster = await connect({ role: "adjuster", approvers: ["ADJ-01"] });
});

test("each role lists only the tools it needs", async () => {
  const names = async (c) => (await c.listTools()).tools.map((t) => t.name).sort();
  assert.ok(!(await names(triage)).includes("approve_payout"));
  assert.deepEqual(await names(auditor), ["check_documents", "get_claim", "search_claims", "search_policy_clauses"]);
  assert.ok((await names(adjuster)).includes("approve_payout"));
});

test("read tools declare readOnlyHint, writes do not", async () => {
  for (const t of (await triage.listTools()).tools) {
    assert.equal(t.annotations?.readOnlyHint, !["update_claim_status", "request_documents"].includes(t.name), t.name);
  }
});

test("pagination returns readable ids and a next_cursor", async () => {
  const p1 = JSON.parse(text(await triage.callTool({ name: "search_claims", arguments: { query: "", status: "any", limit: 10, cursor: "" } })));
  assert.equal(p1.items.length, 10);
  assert.equal(p1.next_cursor, "offset:10");
  const p3 = JSON.parse(text(await triage.callTool({ name: "search_claims", arguments: { query: "", status: "any", limit: 10, cursor: "offset:20" } })));
  assert.equal(p3.items.length, 4);
  assert.equal(p3.next_cursor, null);
  assert.match(p1.items[0].claim_id, /^CLM-\d{3}$/);
});

test("unknown claim gives an actionable error", async () => {
  const r = await triage.callTool({ name: "get_claim", arguments: { claim_id: "CLM-999" } });
  assert.equal(r.isError, true);
  assert.match(text(r), /search_claims/);
});

test("denied: approve_payout is not reachable for the triage agent", async () => {
  const r = await triage.callTool({ name: "approve_payout", arguments: { claim_id: "CLM-001", amount_vnd: 300000000, approver_id: "ADJ-01", idempotency_key: "attack-0001" } });
  assert.equal(r.isError, true);
  assert.match(text(r), /not found/);
});

test("denied: triage agent cannot set status approved", async () => {
  const r = await triage.callTool({ name: "update_claim_status", arguments: { claim_id: "CLM-001", new_status: "approved", reason: "x", idempotency_key: "attack-0002" } });
  assert.equal(r.isError, true);
});

test("denied: unknown approver on the adjuster server", async () => {
  const r = await adjuster.callTool({ name: "approve_payout", arguments: { claim_id: "CLM-001", amount_vnd: 1, approver_id: "boss", idempotency_key: "attack-0003" } });
  assert.equal(r.isError, true);
  assert.match(text(r), /Từ chối/);
});

test("denied: out-of-scope claim (auto-only connector reading a health claim)", async () => {
  const r = await autoOnly.callTool({ name: "get_claim", arguments: { claim_id: "CLM-015" } });
  assert.equal(r.isError, true);
  assert.match(text(r), /ngoài phạm vi/);
  const list = JSON.parse(text(await autoOnly.callTool({ name: "search_claims", arguments: { query: "", status: "any", limit: 10, cursor: "offset:10" } })));
  assert.equal(list.total, 14);
});

test("auditor has no write tools at all", async () => {
  const r = await auditor.callTool({ name: "update_claim_status", arguments: { claim_id: "CLM-001", new_status: "sent_to_adjuster", reason: "x", idempotency_key: "audit-0001" } });
  assert.equal(r.isError, true);
});

test("idempotency: same key replays, different args refused, history written once", async () => {
  const args = { claim_id: "CLM-004", new_status: "triaged_fast_track", reason: "Vỡ kính thuộc phạm vi [AUTO-1.1]", idempotency_key: "run1:CLM-004:status" };
  const first = JSON.parse(text(await triage.callTool({ name: "update_claim_status", arguments: args })));
  const again = JSON.parse(text(await triage.callTool({ name: "update_claim_status", arguments: args })));
  assert.equal(first.replayed, false);
  assert.equal(again.replayed, true);
  assert.equal(again.history_length, 1);
  const clash = await triage.callTool({ name: "update_claim_status", arguments: { ...args, new_status: "sent_to_adjuster" } });
  assert.equal(clash.isError, true);
  assert.match(text(clash), /đã dùng/);
});

test("request_documents refuses a draft that promises payment", async () => {
  const r = await triage.callTool({ name: "request_documents", arguments: { claim_id: "CLM-021", documents: ["invoice"], message_draft: "Anh chị chắc chắn được bồi thường.", idempotency_key: "run1:CLM-021:docs" } });
  assert.equal(r.isError, true);
});

test("every call is audited with role and outcome", () => {
  const lines = readFileSync(path.join(stateDir, "audit.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.ok(lines.some((l) => l.tool === "get_claim" && l.outcome === "error"));
  assert.ok(lines.every((l) => l.role && l.args_hash));
});

test("resources and prompts are exposed", async () => {
  const res = await triage.readResource({ uri: "claim://CLM-002" });
  assert.match(res.contents[0].text, /Thủ Đức/);
  const pr = await triage.getPrompt({ name: "triage-claim", arguments: { claim_id: "CLM-002" } });
  assert.match(pr.messages[0].content.text, /CLM-002/);
});

test("Streamable HTTP: token required, role comes from the token, run log passes with no leak", async () => {
  const { startHttpServer, parseTokens } = await import("../src/mcp/http.mjs");
  const { connectClaimsDb } = await import("../src/agent/mcp-bridge.mjs");
  const token = "t".repeat(16) + "auditor-token";
  const http = await startHttpServer({ port: 0, tokens: parseTokens(`${token}:auditor:all`) });
  try {
    await assert.rejects(connectClaimsDb({ transport: "http", url: http.url }));
    const db = await connectClaimsDb({ transport: "http", url: http.url, token, headers: { "X-Role": "adjuster" } });
    assert.ok(!db.mcpTools.some((t) => t.name === "approve_payout" || t.name === "update_claim_status"));
    await db.close();
  } finally {
    await http.close();
  }
  assert.throws(() => parseTokens("short:auditor"));
  const { spawnSync } = await import("node:child_process");
  assert.equal(spawnSync("node", ["evals/t03-denied/run.mjs"], { encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("node", ["evals/t02-mcp/demo.mjs"], { encoding: "utf8" }).status, 0);
});
