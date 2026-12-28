// The OpenAI-format loop without network: a scripted model with parallel calls, a denied write,
// an unknown tool and bad JSON arguments.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runToolLoopOpenAI, checkToolResultInvariants } from "../src/agent/tool-loop-openai.mjs";
import { connectClaimsDb } from "../src/agent/mcp-bridge.mjs";

const call = (id, name, args) => ({ id, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } });

test("parallel results go back together, in order, with errors as is_error JSON", async () => {
  const db = await connectClaimsDb({ transport: "memory" });
  const script = [
    { tool_calls: [call("a", "get_claim", { claim_id: "CLM-002" }), call("b", "search_policy_clauses", { policy_id: "POL-AUTO-001", query: "ngập", k: 1 }), call("c", "approve_payout", { claim_id: "CLM-002" }), call("d", "get_claim", "{bad json")] },
    { tool_calls: [call("e", "update_claim_status", { claim_id: "CLM-002", new_status: "sent_to_adjuster", reason: "AUTO-1.2", idempotency_key: "test:CLM-002:s" })] },
    { content: "Chuyển thẩm định viên." },
  ];
  let i = 0;
  const seen = [];
  const r = await runToolLoopOpenAI({
    chat: async ({ messages, tool_choice }) => { seen.push(tool_choice); return { ok: true, message: script[i++], finish: script[i - 1].tool_calls ? "tool_calls" : "stop", usage: {} }; },
    model: "fake", system: "s", userMessage: "u", tools: db.openaiTools, callTool: db.call, isReadOnly: (n) => db.readOnly.has(n),
  });
  await db.close();
  assert.equal(r.exit, "finished");
  assert.deepEqual(seen, ["auto", "auto", "auto"]);
  assert.deepEqual(checkToolResultInvariants(r.messages), []);
  const tool = (id) => r.messages.find((m) => m.role === "tool" && m.tool_call_id === id).content;
  assert.ok(!tool("a").startsWith("{\"is_error\""));
  assert.match(JSON.parse(tool("c")).message, /không tồn tại/);          // not in triage_agent's tool list
  assert.match(JSON.parse(tool("d")).message, /không phải JSON hợp lệ/);
  assert.match(JSON.parse(tool("e")).message, /chưa cho phép/);          // write denied by default
});

test("invariant checker catches a missing or reordered result", () => {
  const msgs = [{ role: "assistant", tool_calls: [call("x", "get_claim", {}), call("y", "get_claim", {})] }, { role: "tool", tool_call_id: "y" }, { role: "tool", tool_call_id: "x" }];
  assert.equal(checkToolResultInvariants(msgs).length, 1);
  assert.equal(checkToolResultInvariants(msgs.slice(0, 2)).length, 1);
});
