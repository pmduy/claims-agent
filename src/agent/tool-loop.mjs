// Manual tool-use loop on the Messages API (manual so the host can approve writes and log every call).
// AG03: every tool_use gets exactly one tool_result with the matching id, all results of one turn go
// back together in the next user message (in call order), failures are is_error with an actionable text.
// PE11: tool_choice auto + strict tools (Opus 5.6 rejects forced tool choice).
// Week 2 (G4) extends the exits: token/cost budget, wall clock, no-progress detection, checkpoints.

export async function runToolLoop({
  client, model, system, userMessage, tools, callTool,
  isReadOnly = () => false,
  approveWrite = async () => false, // default deny: a write needs an explicit yes from the operator
  maxSteps = 10, effort = "medium", onEvent = () => {},
}) {
  const messages = [{ role: "user", content: userMessage }];
  const calls = [];
  const usage = { input_tokens: 0, output_tokens: 0 };

  for (let step = 1; step <= maxSteps; step++) {
    const res = await client.beta.messages.create({
      model, max_tokens: 16000, system,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      tools, tool_choice: { type: "auto" },
      output_config: { effort },
      messages,
    });
    usage.input_tokens += res.usage?.input_tokens ?? 0;
    usage.output_tokens += res.usage?.output_tokens ?? 0;
    messages.push({ role: "assistant", content: res.content }); // append-only, unchanged
    onEvent({ type: "turn", step, stop_reason: res.stop_reason });

    if (res.stop_reason === "pause_turn") continue;
    if (res.stop_reason !== "tool_use") {
      const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
      return { exit: res.stop_reason === "end_turn" ? "finished" : res.stop_reason, text, messages, calls, usage, steps: step };
    }

    const uses = res.content.filter((b) => b.type === "tool_use");
    const results = await Promise.all(uses.map(async (u) => {
      const started = Date.now();
      let out;
      try {
        if (!tools.some((t) => t.name === u.name)) {
          out = { isError: true, text: `Tool "${u.name}" không tồn tại. Các tool có thể dùng: ${tools.map((t) => t.name).join(", ")}.` };
        } else if (!isReadOnly(u.name) && !(await approveWrite(u.name, u.input))) {
          out = { isError: true, text: `Người vận hành chưa cho phép ${u.name}. Không thử lại; nêu trong câu trả lời cuối hành động bạn đề xuất và lý do.` };
        } else {
          out = await callTool(u.name, u.input);
        }
      } catch (e) {
        out = { isError: true, text: `${u.name} lỗi: ${e.message}. Kiểm tra tham số rồi thử lại một lần.` };
      }
      calls.push({ step, id: u.id, name: u.name, input: u.input, isError: out.isError, ms: Date.now() - started });
      onEvent({ type: "tool", step, name: u.name, isError: out.isError });
      return { type: "tool_result", tool_use_id: u.id, content: out.text, ...(out.isError ? { is_error: true } : {}) };
    }));
    messages.push({ role: "user", content: results }); // only tool_result blocks, same order as the calls
  }
  return { exit: "step_cap", text: "", messages, calls, usage, steps: maxSteps };
}
