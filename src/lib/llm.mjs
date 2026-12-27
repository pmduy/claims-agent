// The only place that talks to the Claude API.
// Structured output via output_config.format; the reply is still validated with zod before any use (P04).
import Anthropic from "@anthropic-ai/sdk";
import { logCall } from "./log.mjs";

export const MODEL = process.env.CLAIMS_MODEL ?? "claude-opus-5-6";
let client;
const getClient = () => (client ??= new Anthropic());

/**
 * @param {object} o
 * @param {{id,version,hash,system,user}} o.prompt  output of render()
 * @param {import('zod').ZodType} o.schema          zod schema used to validate the reply
 * @param {object} o.jsonSchema                     API schema from toApiSchema()
 * @param {"low"|"medium"|"high"|"xhigh"|"max"} [o.effort]
 * @param {object} [o.meta]                         extra fields for the log line
 */
export async function callStructured({ prompt, schema, jsonSchema, effort = "medium", maxTokens = 16000, meta = {} }) {
  const started = Date.now();
  const res = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: prompt.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: prompt.user }],
    output_config: { effort, format: { type: "json_schema", schema: jsonSchema } },
  });
  const base = {
    template: prompt.id, version: prompt.version, hash: prompt.hash, model: res.model, effort,
    stop_reason: res.stop_reason, ms: Date.now() - started, usage: res.usage, ...meta,
  };
  if (res.stop_reason !== "end_turn") {
    logCall({ ...base, ok: false });
    return { ok: false, reason: res.stop_reason, usage: res.usage };
  }
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    logCall({ ...base, ok: false, reason: "invalid_json" });
    return { ok: false, reason: "invalid_json", usage: res.usage };
  }
  const v = schema.safeParse(parsed);
  logCall({ ...base, ok: v.success, reason: v.success ? undefined : "schema_invalid" });
  if (!v.success) return { ok: false, reason: "schema_invalid", issues: v.error.issues, usage: res.usage };
  return { ok: true, data: v.data, usage: res.usage, ms: base.ms };
}
