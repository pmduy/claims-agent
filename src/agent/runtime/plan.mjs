// AG06 — the plan is a typed object. Every step has a done_when the host can check in code;
// a step that fails its check twice is marked failed and the agent must replan (update_plan).
import { z } from "zod";

const KINDS = ["tool_ok", "subagent_ok", "status_written", "submitted"];
const PLAN_TOOLS = ["get_claim", "check_documents", "update_claim_status", "request_documents", "memory_view"];

export const PlanSchema = z.object({
  steps: z.array(z.object({
    id: z.string().regex(/^s\d{1,2}$/, { error: "id dạng s1, s2, …" }),
    goal: z.string().min(5, { error: "goal cần mô tả việc của bước (≥ 5 ký tự)" }),
    done_when: z.object({
      kind: z.enum(KINDS, { error: `kind là một trong ${KINDS.join(", ")}` }),
      tool: z.string(),
    }),
  })).min(2, { error: "kế hoạch cần ít nhất 2 bước" }).max(8, { error: "tối đa 8 bước" }),
});

export const PLAN_TOOL = {
  type: "function",
  function: {
    name: "update_plan",
    description: "Ghi kế hoạch (lần đầu) hoặc lập lại kế hoạch (khi một bước thất bại). Mỗi bước có done_when để host kiểm bằng code: tool_ok = đã có một lần gọi tool `tool` thành công; subagent_ok = research_policy đã trả về trích dẫn đã kiểm; status_written = đã ghi trạng thái (chỉ chế độ execute); submitted = submit_triage được chấp nhận. Bước đã xong giữ nguyên nếu id và done_when không đổi.",
    parameters: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "s1, s2, …" },
              goal: { type: "string", description: "Việc cần làm ở bước này" },
              done_when: {
                type: "object",
                properties: {
                  kind: { type: "string", enum: KINDS },
                  tool: { type: "string", description: `Tên tool khi kind = tool_ok (${PLAN_TOOLS.join(", ")}); chuỗi rỗng với kind khác` },
                },
                required: ["kind", "tool"],
                additionalProperties: false,
              },
            },
            required: ["id", "goal", "done_when"],
            additionalProperties: false,
          },
        },
      },
      required: ["steps"],
      additionalProperties: false,
    },
  },
};

export const COMPLETE_TOOL = {
  type: "function",
  function: {
    name: "complete_step",
    description: "Báo một bước đã xong. Host kiểm done_when của bước bằng code; chưa đạt thì trả lỗi nói còn thiếu gì. Sai 2 lần ở cùng một bước thì bước đó thất bại và bạn phải lập lại kế hoạch.",
    parameters: { type: "object", properties: { step_id: { type: "string", description: "id của bước, ví dụ s2" } }, required: ["step_id"], additionalProperties: false },
  },
};

const fmtDone = (d) => (d.kind === "tool_ok" ? `tool_ok(${d.tool})` : d.kind);

export function checkDoneWhen(step, state) {
  const d = step.done_when;
  switch (d.kind) {
    case "tool_ok": return state.calls.some((c) => c.name === d.tool && c.outcome === "ok") ? { ok: true } : { ok: false, missing: `chưa có lần gọi ${d.tool} thành công` };
    case "subagent_ok": return state.findings.length ? { ok: true } : { ok: false, missing: "research_policy chưa trả về trích dẫn đã kiểm" };
    case "status_written": return Object.values(state.side_effects).some((e) => e.tool === "update_claim_status") ? { ok: true } : { ok: false, missing: "chưa ghi trạng thái bằng update_claim_status" };
    case "submitted": return state.submission ? { ok: true } : { ok: false, missing: "submit_triage chưa được chấp nhận (bước này tự xong khi nộp đạt)" };
    default: return { ok: false, missing: `kind lạ ${d.kind}` };
  }
}

/** Validates and installs a plan. Returns { ok, text }. */
export function applyPlan(state, args) {
  const parsed = PlanSchema.safeParse(args);
  if (!parsed.success) return { ok: false, text: `Kế hoạch không hợp lệ: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}. Gửi lại update_plan.` };
  const steps = parsed.data.steps;
  if (new Set(steps.map((s) => s.id)).size !== steps.length) return { ok: false, text: "id bước bị trùng. Gửi lại update_plan với id khác nhau." };
  for (const s of steps) {
    if (s.done_when.kind === "tool_ok" && !PLAN_TOOLS.includes(s.done_when.tool)) return { ok: false, text: `Bước ${s.id}: tool "${s.done_when.tool}" không kiểm được bằng tool_ok. Dùng một trong ${PLAN_TOOLS.join(", ")}, hoặc subagent_ok cho research_policy.` };
    if (state.mode !== "execute" && (s.done_when.kind === "status_written" || ["update_claim_status", "request_documents"].includes(s.done_when.tool))) return { ok: false, text: `Bước ${s.id}: chế độ ${state.mode} chỉ đọc, không có bước ghi. Bỏ bước đó; đề xuất trạng thái trong submit_triage.` };
  }
  const old = new Map((state.plan?.steps ?? []).map((s) => [s.id, s]));
  const replan = !!state.plan;
  state.plan = {
    version: (state.plan?.version ?? 0) + 1,
    steps: steps.map((s) => {
      const prev = old.get(s.id);
      const keep = prev && prev.status === "done" && fmtDone(prev.done_when) === fmtDone(s.done_when);
      return { ...s, status: keep ? "done" : "pending", failures: 0 };
    }),
  };
  if (replan) state.replans += 1;
  return { ok: true, replan, text: `Kế hoạch v${state.plan.version}${replan ? " (lập lại)" : ""}:\n${planText(state.plan)}` };
}

export function completeStep(state, stepId) {
  const step = state.plan?.steps.find((s) => s.id === stepId);
  if (!state.plan) return { ok: false, text: "Chưa có kế hoạch. Gọi update_plan trước." };
  if (!step) return { ok: false, text: `Không có bước ${stepId}. Các bước: ${state.plan.steps.map((s) => s.id).join(", ")}.` };
  if (step.status === "done") return { ok: true, progress: false, text: `${stepId} đã xong từ trước.` };
  if (step.status === "failed") return { ok: false, text: `${stepId} đã thất bại; lập lại kế hoạch bằng update_plan.` };
  const c = checkDoneWhen(step, state);
  if (c.ok) { step.status = "done"; return { ok: true, progress: true, text: `${stepId} xong (${fmtDone(step.done_when)} đạt).` }; }
  step.failures += 1;
  if (step.failures >= 2) {
    step.status = "failed";
    return { ok: false, replanNeeded: true, text: `Bước ${stepId} thất bại 2 lần: ${c.missing}. Lập lại kế hoạch bằng update_plan (đổi cách làm hoặc bỏ bước này).` };
  }
  return { ok: false, text: `${stepId} chưa đạt done_when ${fmtDone(step.done_when)}: ${c.missing}. Làm việc còn thiếu rồi gọi lại complete_step.` };
}

/** Marks pending steps whose check now passes (used by the completion gate). */
export function autoComplete(state) {
  for (const s of state.plan?.steps ?? []) if (s.status === "pending" && checkDoneWhen(s, state).ok) s.status = "done";
}

const MARK = { done: "[x]", pending: "[ ]", failed: "[!]" };
export const planText = (plan) => plan.steps.map((s) => `${MARK[s.status]} ${s.id} ${s.goal} — done_when ${fmtDone(s.done_when)}`).join("\n");

export function planMarkdown(state) {
  const lines = [`# ${state.run_id} — ${state.claim_id} (${state.mode})`, "", `Trạng thái: **${state.status}**${state.exit ? ` · exit: \`${state.exit.reason}\`` : ""} · lượt ${state.turn} · token ${state.usage.prompt + state.usage.completion + state.sub_usage.prompt + state.sub_usage.completion} · replan ${state.replans}`, ""];
  lines.push(state.plan ? `## Kế hoạch v${state.plan.version}\n\n${planText(state.plan).split("\n").map((l) => `- ${l}`).join("\n")}` : "_Chưa có kế hoạch._");
  const writes = Object.entries(state.side_effects);
  if (writes.length) lines.push("", "## Đã ghi (idempotency key → kết quả)", "", ...writes.map(([k, v]) => `- \`${k}\` → ${v.tool} ${v.summary}`));
  if (state.submission) lines.push("", "## Kết quả nộp", "", "```json", JSON.stringify(state.submission, null, 1), "```");
  return lines.join("\n") + "\n";
}
