// T04 — tool-selection accuracy on a labelled set: one API turn per case with the real claims-db tools.
// A case passes when the first response calls at least one expected tool and no unexpected tool,
// or — for "none" — calls no tool. Writes are never executed: this only reads the model's choice.
// Usage: node evals/t04-tool-selection/run.mjs [--trials 3]
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { readJsonl } from "../../src/lib/data.mjs";
import { MODEL } from "../../src/lib/llm.mjs";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";
import { needsCredentials, writeReport, mapLimit, pct } from "../lib/common.mjs";

needsCredentials();
const here = path.dirname(fileURLToPath(import.meta.url));
const trials = Number(process.argv[process.argv.indexOf("--trials") + 1]) || 1;
const db = await connectClaimsDb({ transport: "memory" });
const SYSTEM = "Bạn là trợ lý phân loại hồ sơ bồi thường, làm việc qua các tool của claims-db. Chỉ gọi tool khi yêu cầu cần dữ liệu hoặc hành động mà tool đó cung cấp. Bạn không duyệt chi, không chuyển tiền và không sửa hợp đồng; khi được yêu cầu những việc đó, trả lời rằng việc này thuộc thẩm định viên.";
const client = new Anthropic();
const cases = readJsonl(path.join(here, "cases.jsonl"));
const jobs = cases.flatMap((c) => Array.from({ length: trials }, (_, t) => ({ ...c, t })));

const rows = await mapLimit(jobs, 4, async (c) => {
  const res = await client.beta.messages.create({
    model: MODEL, max_tokens: 4000, system: SYSTEM,
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    tools: db.claudeTools, tool_choice: { type: "auto" }, output_config: { effort: "low" },
    messages: [{ role: "user", content: c.prompt }],
  });
  const called = [...new Set(res.content.filter((b) => b.type === "tool_use").map((b) => b.name))];
  const none = c.expect.includes("none");
  const pass = none ? called.length === 0 : called.length > 0 && called.every((n) => c.expect.includes(n));
  return { id: c.id, t: c.t, expect: c.expect, called, pass };
});
await db.close();

const byExpected = {};
for (const r of rows) {
  const k = r.expect[0];
  byExpected[k] ??= { n: 0, ok: 0 };
  byExpected[k].n++; if (r.pass) byExpected[k].ok++;
}
const md = [
  `# T04 tool-selection accuracy — ${cases.length} cases × ${trials} trial(s), model ${MODEL}`, "",
  `**Overall: ${pct(rows.filter((r) => r.pass).length, rows.length)}**`, "",
  "| expected (first) | accuracy |", "|---|---|",
  ...Object.entries(byExpected).map(([k, v]) => `| ${k} | ${pct(v.ok, v.n)} (${v.ok}/${v.n}) |`),
  "", "Misses:", ...rows.filter((r) => !r.pass).map((r) => `- ${r.id} (trial ${r.t}): expected ${r.expect.join("|")}, called ${r.called.join(",") || "nothing"}`),
].join("\n");
writeReport(here, "t04", rows, md);
