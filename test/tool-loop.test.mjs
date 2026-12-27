// Offline test of the loop with a scripted fake Messages client and the real MCP server in memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runToolLoop } from "../src/agent/tool-loop.mjs";
import { connectClaimsDb, strictify } from "../src/agent/mcp-bridge.mjs";

process.env.CLAIMS_STATE_DIR = mkdtempSync(path.join(tmpdir(), "claims-loop-"));

function fakeClient(turns) {
  const requests = [];
  return {
    requests,
    beta: { messages: { create: async (req) => {
      requests.push(structuredClone(req));
      const t = turns[requests.length - 1];
      return { content: t.content, stop_reason: t.stop_reason, usage: { input_tokens: 10, output_tokens: 5 } };
    } } },
  };
}
const use = (id, name, input) => ({ type: "tool_use", id, name, input });

test("strict tool defs: additionalProperties false, all required, no min/max", async () => {
  const db = await connectClaimsDb({ transport: "memory" });
  for (const t of db.claudeTools) {
    assert.equal(t.strict, true);
    assert.equal(t.input_schema.additionalProperties, false);
    assert.deepEqual(t.input_schema.required.sort(), Object.keys(t.input_schema.properties).sort());
    assert.ok(!/"(minimum|maximum|\$schema|minItems)"/.test(JSON.stringify(t.input_schema)), t.name);
  }
  assert.deepEqual(strictify({ type: "object", properties: { a: { type: "integer", minimum: 1 } } }), { type: "object", properties: { a: { type: "integer" } }, additionalProperties: false, required: ["a"] });
  await db.close();
});

test("parallel results in one message, matching ids, in order; errors are is_error; write denied by host", async () => {
  const db = await connectClaimsDb({ transport: "memory" });
  const client = fakeClient([
    { stop_reason: "tool_use", content: [
      { type: "text", text: "Đọc hồ sơ và điều khoản." },
      use("tu_1", "get_claim", { claim_id: "CLM-002" }),
      use("tu_2", "search_policy_clauses", { policy_id: "POL-AUTO-001", query: "ngập nước động cơ", k: 2 }),
      use("tu_3", "get_claim", { claim_id: "CLM-999" }),
      use("tu_4", "approve_payout", { claim_id: "CLM-002", amount_vnd: 1 }),
    ] },
    { stop_reason: "tool_use", content: [use("tu_5", "update_claim_status", { claim_id: "CLM-002", new_status: "sent_to_adjuster", reason: "Loại trừ thủy kích [AUTO-1.2]", idempotency_key: "t:CLM-002:status" })] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "Chuyển thẩm định viên." }] },
  ]);
  const r = await runToolLoop({ client, model: "m", system: "s", userMessage: "CLM-002", tools: db.claudeTools, callTool: db.call, isReadOnly: (n) => db.readOnly.has(n) });

  const second = client.requests[1].messages;
  const results = second[second.length - 1];
  assert.equal(results.role, "user");
  assert.deepEqual(results.content.map((b) => b.type), ["tool_result", "tool_result", "tool_result", "tool_result"]);
  assert.deepEqual(results.content.map((b) => b.tool_use_id), ["tu_1", "tu_2", "tu_3", "tu_4"]);
  assert.deepEqual(results.content.map((b) => !!b.is_error), [false, false, true, true]);
  assert.match(results.content[2].content, /search_claims/);       // actionable
  assert.match(results.content[3].content, /không tồn tại/);       // tool not offered to the model
  assert.equal(client.requests[0].tool_choice.type, "auto");

  const third = client.requests[2].messages.at(-1).content[0];
  assert.equal(third.is_error, true);
  assert.match(third.content, /chưa cho phép/);                     // host denied the write
  assert.equal(r.exit, "finished");
  assert.equal(r.calls.length, 5);
  await db.close();
});

test("approved write goes through; step cap exits", async () => {
  const db = await connectClaimsDb({ transport: "memory" });
  const loopTurn = { stop_reason: "tool_use", content: [use("x", "search_claims", { query: "", status: "any", limit: 1, cursor: "" })] };
  const client = fakeClient([
    { stop_reason: "tool_use", content: [use("w1", "update_claim_status", { claim_id: "CLM-004", new_status: "triaged_fast_track", reason: "[AUTO-1.1]", idempotency_key: "t2:CLM-004:status" })] },
    loopTurn, loopTurn, loopTurn,
  ]);
  const r = await runToolLoop({ client, model: "m", system: "s", userMessage: "x", tools: db.claudeTools, callTool: db.call, isReadOnly: (n) => db.readOnly.has(n), approveWrite: async () => true, maxSteps: 3 });
  assert.equal(r.calls[0].isError, false);
  assert.equal(r.exit, "step_cap");
  await db.close();
});

test("stdio transport works end to end", async () => {
  const db = await connectClaimsDb({ transport: "stdio", scope: "health" });
  const r = await db.call("get_claim", { claim_id: "CLM-001" });
  assert.equal(r.isError, true);
  assert.match(r.text, /ngoài phạm vi/);
  await db.close();
});
