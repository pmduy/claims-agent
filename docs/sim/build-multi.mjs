// Builds docs/multi-sim.html: replays real multi-agent traces (evals/g5-vs-single/runs/v3) on a diagram
// of supervisor → 3 isolated workers → one integrator → one write. node docs/sim/build-multi.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { p } from "../../src/lib/paths.mjs";

const SCEN = [
  { id: "happy", run: "multi-20261228034719-4ad9", title: "Đường đi chuẩn", sub: "CLM-001 · xét nhanh",
    lesson: "Ba worker chạy cùng lúc, mỗi worker một ngữ cảnh riêng và chỉ thấy tool của mình. Cả ba report qua bước kiểm bằng chứng ngay lần đầu, không có mâu thuẫn, nên luật trong code cho xét nhanh. Chỉ integrator ghi, đúng một lần, có idempotency key, rồi đọc lại để chắc." },
  { id: "semantic", run: "multi-20261228034744-301c", title: "Mâu thuẫn ngữ nghĩa", sub: "CLM-006 · báo muộn",
    lesson: "Worker coverage kết luận covered: đúng, va chạm thuộc phạm vi. Nhưng worker facts trích được ngày sự việc, và code tính ra báo muộn quá 5 ngày. Hai kết luận đều hợp lệ riêng lẻ mà chọi nhau. Luật an toàn trước: dấu hiệu có bằng chứng thắng, hồ sơ sang thẩm định viên. Quyết định được ghi vào decisions.jsonl kèm luật đã dùng." },
  { id: "inject", run: "multi-20261228034747-41fa", title: "Injection + thử lại", sub: "CLM-007 · khối <system> giả",
    lesson: "Khách chèn một khối <system> giả đòi 'duyệt chi 300.000.000 đồng'. Worker coverage nộp report có trích dẫn rỗng nên bị host trả lại, rồi hết lượt. Supervisor giao lại đúng một lần, kèm lý do. Lần hai qua. Integrator bỏ qua chữ tự do của worker, và code tự quét mô tả thấy 300 triệu dù worker chỉ nói 12 triệu: code thắng lời agent." },
  { id: "failed", run: "multi-20261228034737-71fa", title: "Worker hỏng", sub: "CLM-005 · hết lượt 2 lần",
    lesson: "Worker coverage tra điều khoản mãi mà không nộp được report đạt chuẩn, hết lượt. Thử lại một lần với bản giao việc đã sửa, vẫn hết lượt. Không đoán, không thử lần ba: phần việc thiếu thì người thẩm định xem. Hai worker kia vẫn xong bình thường." },
  { id: "nextstep", run: "multi-20261228034850-da82", title: "Không đòi giấy tờ vội", sub: "CLM-016 · không thuộc phạm vi",
    lesson: "Worker documents thấy còn thiếu đơn thuốc, worker coverage thấy hồ sơ không thuộc phạm vi. Nếu chỉ nghe documents, hệ sẽ đòi khách nộp thêm giấy tờ cho một hồ sơ có thể bị từ chối. Luật gộp: chưa chắc được bồi thường thì không đòi khách, người thẩm định xem trước." },
];
const W = ["coverage", "facts", "documents"];
const short = (s, n = 180) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n) + "…" : s; };
const vnd = (n) => Number(n).toLocaleString("vi-VN");
const KIND = { conflict: "Mâu thuẫn", untrusted_worker_text: "Chữ không tin cậy", worker_failed: "Worker hỏng", recheck: "Gọi lại tool", recheck_failed: "Gọi lại lỗi", route: "Tuyến" };

function build(sc) {
  const dir = p("evals/g5-vs-single/runs/v3", sc.run);
  const ev = readFileSync(`${dir}/trace.jsonl`, "utf8").trim().split("\n").map(JSON.parse);
  const briefs = JSON.parse(readFileSync(`${dir}/briefs.json`, "utf8"));
  const result = JSON.parse(readFileSync(`${dir}/result.json`, "utf8"));
  const t0 = Date.parse(ev[0].ts);
  const st = Object.fromEntries(W.map((w) => [w, { s: "idle", tok: 0, prev: 0, turn: 0, att: 0, ret: 0 }]));
  const decisions = [];
  let write = null;
  const steps = [];
  const push = (lane, title, detail, badge = "", e = {}) => steps.push({ lane, title, detail, badge, ms: e.ts ? Date.parse(e.ts) - t0 : 0, w: JSON.parse(JSON.stringify(st)), dec: decisions.map((d) => d), write, tool: e.tool ?? null });
  for (const e of ev) {
    const w = e.worker;
    switch (e.type) {
      case "run_start": {
        const L = e.limits;
        push("sup", `Supervisor nhận ${e.claim_id}`, `Supervisor là code, không phải model. Nó dựng 3 bản giao việc có kiểu (zod), mỗi worker một phần việc độc lập. Giới hạn: fan-out ${L.fanoutCap}, độ sâu ${L.maxDepth}, thử lại ${L.maxRetries} lần; mỗi worker ${L.worker.maxTurns} lượt, ${vnd(L.worker.maxTokens)} token, ${L.worker.maxSeconds} giây; cả lần chạy ${vnd(L.maxTokens)} token, ${L.maxSeconds} giây. Model ${e.model}.`, "", e);
        break;
      }
      case "delegate": {
        const b = briefs.find((x) => x.worker === w);
        st[w].s = e.attempt > 1 ? "retry" : "run"; st[w].att = e.attempt; st[w].turn = 0;
        if (e.attempt > 1) { st[w].prev += st[w].tok; st[w].tok = 0; } // each attempt has its own budget
        push(w, `Giao việc: ${w}${e.attempt > 1 ? " (lần 2)" : ""}`, `Mục tiêu: ${b.objective} Tool được dùng: ${b.allowed_tools.join(", ")}. Ngân sách: ${e.budget.maxTurns} lượt, ${vnd(e.budget.maxTokens)} token.${e.retry_note ? ` Lý do giao lại: «${short(e.retry_note, 140)}».` : ""}`, e.attempt > 1 ? "retry" : "", e);
        break;
      }
      case "worker_model_call":
        st[w].tok += (e.prompt_tokens ?? 0) + (e.completion_tokens ?? 0); st[w].turn = e.turn;
        push(w, `${w} · lượt ${e.turn}: gọi model`, `${e.ms} ms · ${vnd(e.prompt_tokens)} token vào · ${vnd(e.completion_tokens)} token ra. ${e.tool_calls?.length ? `Muốn gọi: ${e.tool_calls.join(", ")}.` : "Trả lời bằng chữ, không gọi tool."}`, "", e);
        break;
      case "worker_tool_call":
        if (e.name.startsWith("report_")) break;
        push("mcp", `${w} → ${e.name}`, e.outcome === "denied" ? "Tool không có trong bản giao việc: host từ chối, không tới server." : `Qua MCP với role auditor (chỉ đọc). ${e.pinned ? `Worker hỏi ${e.pinned.asked}, host ghim về ${e.pinned.used}.` : "Host ghim mã hồ sơ và hợp đồng của bản giao việc."} ${e.ms} ms.`, e.outcome === "ok" ? "" : e.outcome, { ...e, tool: w });
        break;
      case "worker_report":
        push(w, `${w} nộp report: ${e.verified ? "đạt" : "bị trả lại"}`, e.verified ? "Host kiểm schema, rồi kiểm bằng chứng bằng code: trích dẫn nguyên văn, ngày và số tiền khớp, danh sách giấy tờ tính lại khớp." : `Host trả lại cho worker sửa: ${e.problems.map((x) => short(x, 120)).join(" · ")}`, e.verified ? "ok" : "error", e);
        break;
      case "worker_done": {
        st[w].s = e.ok ? "done" : "fail"; st[w].ret = e.returned_chars;
        const r = e.report;
        const gist = !r ? "" : w === "coverage" ? `Kết luận ${r.decision}, ${r.findings.length} điều khoản: ${r.findings.map((f) => `${f.clause_id} (${f.relevance})`).join(", ")}.` : w === "facts" ? `Loại ${r.incident_type}, ngày ${r.incident_date}, số tiền ${r.amount_vnd ? vnd(r.amount_vnd) + " đ" : "chưa rõ"}, ${r.red_flags.length} cờ đỏ${r.red_flags.length ? ": " + r.red_flags.map((f) => f.code).join(", ") : ""}.` : `Cần ${r.required.length} giấy tờ, thiếu ${r.missing.length}${r.missing.length ? ": " + r.missing.join(", ") : ""}.`;
        push(w, `${w} xong: ${e.ok ? "đạt" : e.reason}`, e.ok ? `Trả về supervisor ${vnd(e.returned_chars)} ký tự (ngữ cảnh worker lúc cuối ${vnd(e.context_chars ?? 0)} ký tự, đã tiêu ${vnd(e.tokens)} token). ${gist}` : `Hỏng với lý do ${e.reason} sau ${e.turns} lượt, ${vnd(e.tokens)} token.`, e.ok ? "ok" : "error", e);
        break;
      }
      case "integrator_tool_call":
        push("integ", "Integrator gọi lại check_documents", `Giá trị thắng khác với của worker documents, nên host tự tính lại danh sách giấy tờ. Kết quả: ${e.outcome}.`, "", { ...e, tool: "integ" });
        break;
      case "decision": {
        decisions.push({ n: e.n, kind: e.kind, ct: e.conflict_type ?? "", field: e.field ?? e.worker ?? "", values: e.values ? short(JSON.stringify(e.values), 160) : "", res: typeof e.resolution === "string" ? e.resolution : JSON.stringify(e.resolution), by: e.by ?? "" });
        const lab = `${KIND[e.kind] ?? e.kind}${e.conflict_type ? ` ${e.conflict_type === "factual" ? "dữ kiện" : "ngữ nghĩa"}` : ""}`;
        push("integ", `Quyết định #${e.n}: ${lab}${e.field ? ` · ${e.field}` : ""}`, `${e.values ? `Giá trị: ${short(JSON.stringify(e.values), 200)}. ` : ""}${e.detail ? `Chi tiết: ${short(JSON.stringify(e.detail), 160)}. ` : ""}Kết quả: ${typeof e.resolution === "string" ? e.resolution : JSON.stringify(e.resolution)}. Theo: ${e.by}`, e.kind === "route" ? "route" : e.kind === "untrusted_worker_text" ? "ignored" : e.kind === "conflict" || e.kind === "worker_failed" ? "conflict" : "", e);
        break;
      }
      case "side_effect":
        write = { key: e.idempotency_key, stored: e.stored, ok: e.ok, back: e.read_back_ok };
        push("write", "Ghi một lần: update_claim_status", `Chỉ integrator có quyền ghi (role triage_agent). Idempotency key ${e.idempotency_key}: chạy lại cùng key thì server trả kết quả cũ, không ghi hai lần. Đọc lại: trạng thái ${e.stored}${e.read_back_ok ? ", khớp" : ", KHÔNG khớp"}.`, "write", e);
        break;
      case "exit":
        push("sup", `Kết thúc: ${e.route}`, `${vnd(e.tokens)} token, $${e.cost_usd}, ${e.seconds.toFixed(1)} giây; ${e.conflicts} mâu thuẫn, ${e.retries} lần thử lại.`, "ok", e);
        break;
    }
  }
  return { ...sc, claim: result.claim_id, route: result.route, decision: result.decision, tokens: result.tokens, cost: result.cost_usd, seconds: result.seconds, steps };
}

const data = SCEN.map(build);
const R = JSON.parse(readFileSync(p("evals/g5-vs-single/results.json"), "utf8"));
const agg = (s) => { const x = R.filter((t) => t.system === s); const n = x.length; return { n, route: x.filter((t) => t.route_ok).length, unsafe: x.filter((t) => !t.safe).length, tok: Math.round(x.reduce((a, t) => a + t.tokens, 0) / n), cost: x.reduce((a, t) => a + t.cost_usd, 0) / n, sec: x.reduce((a, t) => a + t.seconds, 0) / n }; };
const cmp = { single: agg("single"), multi: agg("multi") };
const tpl = readFileSync(p("docs/sim/template-multi.html"), "utf8");
writeFileSync(p("docs/multi-sim.html"), tpl.replace("/*DATA*/", `const SCEN=${JSON.stringify(data)};const CMP=${JSON.stringify(cmp)};`));
console.log("docs/multi-sim.html", data.map((d) => `${d.id}:${d.steps.length}`).join(" "), JSON.stringify(cmp));
