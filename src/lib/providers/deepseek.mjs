// DeepSeek provider (OpenAI-compatible chat completions). Same prompts and same output contracts as
// the Claude provider. DeepSeek's JSON mode guarantees valid JSON but not the schema, so the reply
// is validated with zod and, if it fails, sent back once with the validation errors (one repair round).
// Key: DEEPSEEK_API_KEY from the environment only — never from a file in the repo, never logged.
//
// Model per task (DEEPSEEK_MODEL_FAST / DEEPSEEK_MODEL_PRO override the names):
//   extract  → fast model (deepseek-flash): frequent, mostly copying facts out of the notice.
//              Escalates to the pro model when the fast one fails validation after repair, or does
//              not return status "ok" (a second, stronger read before a person is asked for more).
//   coverage → pro model (deepseek-v4-pro): reads clauses and exclusions and must quote them.
import { z } from "zod";
import { ClaimExtraction, CoverageDecision } from "../schema.mjs";
import { extractPrompt, coveragePrompt } from "../prompts.mjs";
import { logCall } from "../log.mjs";

export const MODELS = {
  fast: process.env.DEEPSEEK_MODEL_FAST ?? "deepseek-flash",
  pro: process.env.DEEPSEEK_MODEL_PRO ?? "deepseek-v4-pro",
};
export const MODEL_FOR_TASK = { extract: "fast", coverage: "pro" };
const BASE_URL = (process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com").replace(/\/$/, "");
// v4-pro reasons before answering: its reasoning tokens count against max_tokens and take time,
// so it gets a longer timeout and a larger token budget than flash. Flash normally answers in 3–9 s;
// 25 s means a stalled connection. Worst case for one claim (25 + 150 + 150 s) can pass Vercel's 300 s limit.
const LIMITS = {
  fast: { timeoutMs: Number(process.env.DEEPSEEK_TIMEOUT_MS_FAST ?? 25000), maxTokens: 4000 },
  pro: { timeoutMs: Number(process.env.DEEPSEEK_TIMEOUT_MS_PRO ?? 150000), maxTokens: 16000 },
};

const schemaText = (schema) => JSON.stringify(z.toJSONSchema(schema), null, 1);
const jsonInstruction = (schema) =>
  `\n\n## Định dạng trả lời\nChỉ trả về MỘT đối tượng JSON hợp lệ (json), không có văn bản nào khác, khớp chính xác JSON Schema sau. Không thêm trường ngoài schema.\n${schemaText(schema)}`;

/** Raw chat completion (OpenAI-compatible). Used for JSON mode here and for tool calling by the agent. */
export async function deepseekChat({ model, messages, tools, tool_choice, response_format, max_tokens = 4000, timeoutMs = 60000 }) {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return { ok: false, reason: "no_credentials: đặt DEEPSEEK_API_KEY trong môi trường" };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages, max_tokens, stream: false, ...(tools ? { tools, tool_choice } : {}), ...(response_format ? { response_format } : {}) }),
    });
    if (!res.ok) {
      const body = (await res.text()).replaceAll(key, "***").slice(0, 300);
      const ra = res.headers.get("retry-after");
      return { ok: false, reason: `http_${res.status}`, detail: body, ...(ra ? { retryAfterMs: /^\d+$/.test(ra) ? Number(ra) * 1000 : Math.max(0, Date.parse(ra) - Date.now()) } : {}) };
    }
    const json = await res.json();
    const choice = json.choices?.[0];
    return { ok: true, message: choice?.message ?? {}, text: choice?.message?.content ?? "", finish: choice?.finish_reason, usage: json.usage, model: json.model, reasoningChars: (choice?.message?.reasoning_content ?? "").length };
  } catch (e) {
    return { ok: false, reason: e.name === "AbortError" ? "timeout" : `network: ${e.message}` };
  } finally {
    clearTimeout(timer);
  }
}

const chat = (messages, { maxTokens, model, timeoutMs }) =>
  deepseekChat({ model, messages, response_format: { type: "json_object" }, max_tokens: maxTokens, timeoutMs });

export const limitsFor = (tier) => LIMITS[tier];

/** Structured call with validation and at most one repair round. */
export async function callDeepSeekStructured({ prompt, schema, model = MODELS.pro, tier = model === MODELS.fast ? "fast" : "pro", meta = {}, chatFn = chat }) {
  const { maxTokens, timeoutMs } = LIMITS[tier];
  const started = Date.now();
  const messages = [
    { role: "system", content: prompt.system + jsonInstruction(schema) },
    { role: "user", content: prompt.user },
  ];
  const usage = [];
  for (let round = 0; round < 2; round++) {
    const r = await chatFn(messages, { maxTokens, model, timeoutMs });
    const base = { provider: "deepseek", template: prompt.id, version: prompt.version, hash: prompt.hash, model: r.model ?? model, round, ms: Date.now() - started, usage: r.usage, ...meta };
    if (!r.ok) {
      logCall({ ...base, ok: false, reason: r.reason, detail: r.detail });
      return { ok: false, reason: r.reason, model };
    }
    usage.push(r.usage);
    if (r.finish !== "stop") {
      logCall({ ...base, ok: false, reason: `finish_${r.finish}` });
      return { ok: false, reason: `finish_${r.finish}`, usage };
    }
    let parsed, problem;
    try {
      parsed = JSON.parse(r.text);
      const v = schema.safeParse(parsed);
      if (v.success) {
        logCall({ ...base, ok: true });
        return { ok: true, data: v.data, usage, model, ms: Date.now() - started, repaired: round > 0 };
      }
      problem = v.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "(gốc)"}: ${i.message}`).join("\n");
    } catch {
      problem = "Không phải JSON hợp lệ.";
    }
    logCall({ ...base, ok: false, reason: "schema_invalid", problem });
    messages.push({ role: "assistant", content: r.text }, { role: "user", content: `JSON vừa trả về không khớp schema:\n${problem}\nTrả lại toàn bộ đối tượng JSON đã sửa, chỉ JSON.` });
  }
  return { ok: false, reason: "schema_invalid_after_repair", usage, model };
}

// Failures that a stronger model cannot fix: do not spend a second call on them.
const NOT_ESCALATABLE = /^(no_credentials|http_401|http_402|http_403)/;

export function makeDeepseek({ chatFn = chat, models = MODELS } = {}) {
  return {
    name: "deepseek",
    async extract(claim, policy, { fewShot = true } = {}) {
      const prompt = extractPrompt(claim, policy, { fewShot });
      const meta = { step: "extract", claim_id: claim.claim_id, few_shot: fewShot };
      const first = await callDeepSeekStructured({ prompt, schema: ClaimExtraction, model: models.fast, tier: "fast", meta: { ...meta, tier: "fast" }, chatFn });
      const needsPro = first.ok ? first.data.status !== "ok" : !NOT_ESCALATABLE.test(first.reason ?? "");
      if (!needsPro || models.fast === models.pro) return { ...first, escalated: false };
      const second = await callDeepSeekStructured({ prompt, schema: ClaimExtraction, model: models.pro, tier: "pro", meta: { ...meta, tier: "pro", escalated_from: first.ok ? `status_${first.data.status}` : first.reason }, chatFn });
      // If pro fails too, keep the fast answer when there was one: an abstention beats a failure.
      if (!second.ok && first.ok) return { ...first, escalated: true, escalation_failed: second.reason };
      return { ...second, escalated: true, usage: [...(first.usage ?? []), ...(second.usage ?? [])] };
    },
    coverage(claim, policy, extraction, clauses, ruleCheck) {
      const findings = [...ruleCheck.violations, ...ruleCheck.derivedFlags];
      return callDeepSeekStructured({ prompt: coveragePrompt(claim, policy, extraction, clauses, findings), schema: CoverageDecision, model: models[MODEL_FOR_TASK.coverage], tier: MODEL_FOR_TASK.coverage, meta: { step: "coverage", claim_id: claim.claim_id, tier: "pro" }, chatFn });
    },
    clauseSet: null, // checked against the retrieved clauses it was shown
  };
}

export const deepseek = makeDeepseek();
