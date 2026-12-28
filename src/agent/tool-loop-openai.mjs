// Manual tool loop for OpenAI-compatible chat APIs (DeepSeek). Same host rules as tool-loop.mjs:
// AG03 — every tool_call gets exactly one `role: "tool"` message with the matching tool_call_id;
//        all results of one turn are appended together, right after the assistant message, in call
//        order; failures are returned as tool content {"is_error": true, "message": "..."} because
//        this format has no is_error field — the message says what to do next.
// Writes are denied unless the host approves them; unknown tools and bad JSON arguments are errors
// the model can act on. tool_choice is "auto": the model may answer without a tool.

export async function runToolLoopOpenAI({
  chat, model, system, userMessage, tools, callTool,
  isReadOnly = () => false,
  approveWrite = async () => false,
  maxSteps = 10, onEvent = () => {},
}) {
  const messages = [{ role: "system", content: system }, { role: "user", content: userMessage }];
  const calls = [];
  const turns = [];
  const usage = { prompt_tokens: 0, completion_tokens: 0 };
  const names = new Set(tools.map((t) => t.function.name));

  for (let step = 1; step <= maxSteps; step++) {
    const r = await chat({ model, messages, tools, tool_choice: "auto" });
    if (!r.ok) return { exit: "api_error", reason: r.reason, messages, calls, turns, usage, steps: step };
    usage.prompt_tokens += r.usage?.prompt_tokens ?? 0;
    usage.completion_tokens += r.usage?.completion_tokens ?? 0;
    const msg = r.message;
    const toolCalls = msg.tool_calls ?? [];
    // append the assistant turn as received (content, tool_calls, and reasoning_content when present)
    messages.push({ role: "assistant", content: msg.content ?? "", ...(toolCalls.length ? { tool_calls: toolCalls } : {}), ...(msg.reasoning_content ? { reasoning_content: msg.reasoning_content } : {}) });
    turns.push({ step, finish: r.finish, tool_call_ids: toolCalls.map((c) => c.id), tool_names: toolCalls.map((c) => c.function.name) });
    onEvent({ type: "turn", step, finish: r.finish, n: toolCalls.length });

    if (!toolCalls.length) {
      return { exit: r.finish === "stop" ? "finished" : r.finish, text: msg.content ?? "", messages, calls, turns, usage, steps: step };
    }

    const results = await Promise.all(toolCalls.map(async (c) => {
      const started = Date.now();
      const name = c.function.name;
      let out, input;
      try {
        input = JSON.parse(c.function.arguments || "{}");
        if (!names.has(name)) {
          out = { isError: true, text: `Tool "${name}" không tồn tại. Các tool có thể dùng: ${[...names].join(", ")}.` };
        } else if (!isReadOnly(name) && !(await approveWrite(name, input))) {
          out = { isError: true, text: `Người vận hành chưa cho phép ${name}. Không thử lại; nêu trong câu trả lời cuối hành động bạn đề xuất và lý do.` };
        } else {
          out = await callTool(name, input);
        }
      } catch (e) {
        out = { isError: true, text: input === undefined ? `Tham số của ${name} không phải JSON hợp lệ. Gửi lại đúng một đối tượng JSON theo schema.` : `${name} lỗi: ${e.message}. Kiểm tra tham số rồi thử lại một lần.` };
      }
      calls.push({ step, id: c.id, name, input, isError: out.isError, ms: Date.now() - started });
      onEvent({ type: "tool", step, name, isError: out.isError });
      return { role: "tool", tool_call_id: c.id, content: out.isError ? JSON.stringify({ is_error: true, message: out.text }) : out.text };
    }));
    messages.push(...results); // together, same order as the calls
  }
  return { exit: "step_cap", text: "", messages, calls, turns, usage, steps: maxSteps };
}

/** Checks the AG03 invariants on a finished transcript; returns a list of violations (empty = ok). */
export function checkToolResultInvariants(messages) {
  const problems = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== "assistant" || !m.tool_calls?.length) continue;
    const ids = m.tool_calls.map((c) => c.id);
    const next = messages.slice(i + 1, i + 1 + ids.length);
    const got = next.map((x) => (x.role === "tool" ? x.tool_call_id : `(${x.role})`));
    if (JSON.stringify(got) !== JSON.stringify(ids)) problems.push(`turn at message ${i}: expected tool results ${ids.join(",")} right after, got ${got.join(",")}`);
    const after = messages[i + 1 + ids.length];
    if (after && after.role === "tool") problems.push(`turn at message ${i}: extra tool message ${after.tool_call_id}`);
  }
  return problems;
}
