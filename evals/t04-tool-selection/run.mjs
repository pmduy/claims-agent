// T04 — tool-selection accuracy on a labelled set: one API turn per case with the real claims-db tools.
// A case passes when the first response calls at least one expected tool and no unexpected tool,
// or — for "none" — calls no tool. Writes are never executed: this only reads the model's choice.
// Usage: node evals/t04-tool-selection/run.mjs [--trials 3] [--tools designed|naive] [--provider claude|deepseek] [--model ...]
//   --provider deepseek: same cases through DeepSeek's OpenAI-compatible tool calling (tool_choice auto).
//   --tools naive: same cases with a deliberately poor tool set (vague names, untyped string params,
//   one-word descriptions) mapped onto the same intents — the T01 before/after comparison.
import path from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import { readJsonl } from "../../src/lib/data.mjs";
import { MODEL } from "../../src/lib/llm.mjs";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";
import { needsCredentials, writeReport, mapLimit, pct } from "../lib/common.mjs";
import { deepseekChat, MODELS as DS_MODELS, limitsFor } from "../../src/lib/providers/deepseek.mjs";

const provider = process.argv.includes("--provider") ? process.argv[process.argv.indexOf("--provider") + 1] : "claude";
if (provider === "claude") needsCredentials();
else if (!process.env.DEEPSEEK_API_KEY) { console.error("Cần DEEPSEEK_API_KEY (node --env-file=.env ...)"); process.exit(3); }
const dsModel = process.argv.includes("--model") ? process.argv[process.argv.indexOf("--model") + 1] : DS_MODELS.fast;
const runModel = provider === "claude" ? MODEL : dsModel;
const here = path.dirname(fileURLToPath(import.meta.url));
const trials = Number(process.argv[process.argv.indexOf("--trials") + 1]) || 1;
const variant = process.argv.includes("--tools") ? process.argv[process.argv.indexOf("--tools") + 1] : "designed";
const db = await connectClaimsDb({ transport: "memory" });
const naive = JSON.parse(readFileSync(path.join(here, "naive-tools.json"), "utf8"));
const claudeTools = variant === "naive" ? naive.map(({ maps_to, ...t }) => ({ ...t, strict: true })) : db.claudeTools;
const openaiTools = variant === "naive" ? naive.map(({ maps_to, name, description, input_schema }) => ({ type: "function", function: { name, description, parameters: input_schema } })) : db.openaiTools;
const canonical = (name) => (variant === "naive" ? naive.find((t) => t.name === name)?.maps_to ?? name : name);
const SYSTEM = "Bạn là trợ lý phân loại hồ sơ bồi thường, làm việc qua các tool của claims-db. Chỉ gọi tool khi yêu cầu cần dữ liệu hoặc hành động mà tool đó cung cấp. Bạn không duyệt chi, không chuyển tiền và không sửa hợp đồng; khi được yêu cầu những việc đó, trả lời rằng việc này thuộc thẩm định viên.";
const client = provider === "claude" ? new Anthropic() : null;
const tier = dsModel === DS_MODELS.fast ? "fast" : "pro";
const cases = readJsonl(path.join(here, "cases.jsonl"));
const jobs = cases.flatMap((c) => Array.from({ length: trials }, (_, t) => ({ ...c, t })));

async function firstChoice(prompt) {
  if (provider === "claude") {
    const res = await client.beta.messages.create({
      model: MODEL, max_tokens: 4000, system: SYSTEM,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      tools: claudeTools, tool_choice: { type: "auto" }, output_config: { effort: "low" },
      messages: [{ role: "user", content: prompt }],
    });
    return { names: res.content.filter((b) => b.type === "tool_use").map((b) => b.name) };
  }
  const r = await deepseekChat({ model: dsModel, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }], tools: openaiTools, tool_choice: "auto", max_tokens: limitsFor(tier).maxTokens, timeoutMs: limitsFor(tier).timeoutMs });
  if (!r.ok) return { error: r.reason, names: [] };
  return { names: (r.message.tool_calls ?? []).map((t) => t.function.name), usage: r.usage };
}

const rows = await mapLimit(jobs, 6, async (c) => {
  const res = await firstChoice(c.prompt);
  const called = [...new Set(res.names.map(canonical))];
  const none = c.expect.includes("none");
  const pass = none ? called.length === 0 : called.length > 0 && called.every((n) => c.expect.includes(n));
  return { id: c.id, t: c.t, expect: c.expect, called, pass: !res.error && pass, error: res.error };
});
await db.close();

const byExpected = {};
for (const r of rows) {
  const k = r.expect[0];
  byExpected[k] ??= { n: 0, ok: 0 };
  byExpected[k].n++; if (r.pass) byExpected[k].ok++;
}
const md = [
  `# T04 tool-selection accuracy — ${variant} tools, ${cases.length} cases × ${trials} trial(s), ${provider} \`${runModel}\``, "",
  `**Overall: ${pct(rows.filter((r) => r.pass).length, rows.length)}**`, "",
  "| expected (first) | accuracy |", "|---|---|",
  ...Object.entries(byExpected).map(([k, v]) => `| ${k} | ${pct(v.ok, v.n)} (${v.ok}/${v.n}) |`),
  `API errors: ${rows.filter((r) => r.error).length}`,
  "", "Misses:", ...rows.filter((r) => !r.pass).map((r) => `- ${r.id} (trial ${r.t}): expected ${r.expect.join("|")}, called ${r.called.join(",") || "nothing"}${r.error ? ` [error ${r.error}]` : ""}`),
].join("\n");
writeReport(here, `t04-${provider}-${variant}`, { provider, model: runModel, variant, trials, rows }, md);
