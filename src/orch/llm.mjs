// One structured model call through a tool: ask, parse, validate with zod, one repair round.
export async function callTool({ chat, model, system, user, tool, schema, maxTokens = 3000, timeoutMs, emit = () => {}, label }) {
  const messages = [{ role: "system", content: system }, { role: "user", content: user }];
  const usage = { prompt: 0, completion: 0 };
  for (let round = 0; round < 3; round++) {
    const r = await chat({ model, messages, tools: [tool], tool_choice: "auto", max_tokens: maxTokens, ...(timeoutMs ? { timeoutMs } : {}) });
    if (!r.ok) return { ok: false, reason: r.reason, usage, budget_stop: r.budget_stop };
    usage.prompt += r.usage?.prompt_tokens ?? 0; usage.completion += r.usage?.completion_tokens ?? 0;
    emit("model_call", { label, round, prompt_tokens: r.usage?.prompt_tokens, completion_tokens: r.usage?.completion_tokens });
    const call = (r.message.tool_calls ?? []).find((c) => c.function.name === tool.function.name);
    messages.push({ role: "assistant", content: r.message.content ?? "", ...(r.message.tool_calls ? { tool_calls: r.message.tool_calls } : {}) });
    for (const c of r.message.tool_calls ?? []) if (c !== call) messages.push({ role: "tool", tool_call_id: c.id, content: "Không dùng tool này." });
    if (!call) { messages.push({ role: "user", content: `Gọi ${tool.function.name} để trả kết quả.` }); continue; }
    let args;
    try { args = JSON.parse(call.function.arguments || "{}"); } catch { messages.push({ role: "tool", tool_call_id: call.id, content: "Tham số không phải JSON hợp lệ. Gọi lại." }); continue; }
    const v = schema.safeParse(args);
    if (v.success) return { ok: true, value: v.data, usage };
    const problems = v.error.issues.slice(0, 6).map((i) => `${i.path.join(".") || "(gốc)"}: ${i.message}`);
    emit("schema_reject", { label, round, problems });
    messages.push({ role: "tool", tool_call_id: call.id, content: `Sai schema, sửa và gọi lại: ${problems.join("; ")}` });
  }
  return { ok: false, reason: "no_valid_tool_call", usage };
}
export const fnTool = (name, description, parameters) => ({ type: "function", function: { name, description, parameters } });
