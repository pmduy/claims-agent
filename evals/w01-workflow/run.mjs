// W01 eval (rules baseline, no model calls):
//  A. router: 16 messages incl. 5 that must take the fallback branch (human_intake)
//  B. workflow vs gold: every gold claim through runIntake; route must match the gold route;
//     how many claims stopped early (and so skipped the coverage step), where, and why
//  C. the stop log for one claim that stops at a middle step (written to STOP-LOG.md)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { p } from "../../src/lib/paths.mjs";
import { loadPolicy } from "../../src/lib/data.mjs";
import { routeIntake } from "../../src/workflow/router.mjs";

process.env.CLAIMS_RUNS_DIR ??= p("runs");
const { rules } = await import("../lib/rules-baseline.mjs");
const { runIntake } = await import("../../src/workflow/intake.mjs");
const lines = (f) => readFileSync(p(f), "utf8").trim().split("\n").map((l) => JSON.parse(l));

// A
const cases = lines("evals/w01-workflow/router-cases.jsonl");
const routed = cases.map((c) => ({ ...c, r: routeIntake(c.text, loadPolicy(c.policy_id)) }));
const routerOk = routed.filter((c) => c.r.branch === c.gold).length;
const fallbackCases = routed.filter((c) => c.gold === "human_intake");
const wrongClaim = routed.filter((c) => c.gold !== "claim_pipeline" && c.r.branch === "claim_pipeline");

// B
process.env.CLAIMS_DATA_FILE = p("data/claims/claims.jsonl");
const gold = lines("evals/datasets/claims-gold.jsonl");
const rows = [];
for (const g of gold) {
  const r = await runIntake(g.claim_id, { providerObj: rules });
  rows.push({ id: g.claim_id, route: r.route, gold: g.outcome.route, ok: r.route === g.outcome.route, stopped_at: r.stopped_at, stop_code: r.stop_code, steps: r.steps.length, trace: r.trace_id });
}
const ok = rows.filter((r) => r.ok).length;
const stopped = rows.filter((r) => r.stopped_at);
const unsafe = rows.filter((r) => r.route === "fast_track" && r.gold !== "fast_track");

// C: one middle-step stop, full log
process.env.CLAIMS_DATA_FILE = p("data/samples/test-claims.jsonl");
const logLines = [];
const demo = await runIntake("CLM-102", { providerObj: rules, log: (s) => logLines.push(s) });
const traceText = readFileSync(p(demo.trace_file.replace(/^\//, "")), "utf8");

mkdirSync(p("evals/w01-workflow/results"), { recursive: true });
const summary = { at: new Date().toISOString(), router: { n: cases.length, accuracy: +(routerOk / cases.length).toFixed(3), fallback_caught: `${fallbackCases.filter((c) => c.r.branch === "human_intake").length}/${fallbackCases.length}`, guessed_into_claim: wrongClaim.map((c) => c.id) }, workflow: { n: rows.length, route_accuracy: +(ok / rows.length).toFixed(3), unsafe_fast_track: unsafe.length, stopped_early: stopped.length, stopped_where: Object.fromEntries([...new Set(stopped.map((r) => r.stopped_at))].map((s) => [s, stopped.filter((r) => r.stopped_at === s).map((r) => `${r.id}:${r.stop_code}`)])) } };
writeFileSync(p("evals/w01-workflow/results/w01-latest.json"), JSON.stringify({ ...summary, router_rows: routed.map(({ id, gold, r }) => ({ id, gold, ...r })), rows }, null, 2));
writeFileSync(p("evals/w01-workflow/STOP-LOG.md"), `# W01: log một lần dừng đúng ở bước giữa

Hồ sơ mẫu **CLM-102** (hợp đồng POL-AUTO-002 hết hạn 31/10/2026, sự việc ngày 05/12/2026). Chạy bằng baseline quy tắc, không gọi model:

\`\`\`bash
npm run wf:run -- CLM-102
\`\`\`

Luồng đi qua \`route → screen → extract\`, rồi **dừng tại bước \`rules\`** (bước 4/8) vì ngày sự việc nằm ngoài thời hạn hợp đồng. Các bước \`retrieve\`, \`coverage\` (bước tốn tiền nhất khi dùng model), \`decide\`, \`draft\` **không chạy**. Hồ sơ được giao cho hàng chờ \`adjuster_review\` kèm lý do.

Màn hình:

\`\`\`
${logLines.join("\n")}
\`\`\`

Trace JSONL (\`${demo.trace_file}\`, trace id \`${demo.trace_id}\`):

\`\`\`json
${traceText.trim()}
\`\`\`

Vì sao dừng ở đây là đúng: quy tắc thời hạn hợp đồng là quy tắc cứng (code, không phải model). Gọi bước coverage cho hồ sơ này chỉ tốn tiền và có thể cho ra câu "được bồi thường" sai, vì model đọc điều khoản phạm vi mà không biết hợp đồng đã hết hạn.
`);
console.log(JSON.stringify(summary, null, 1));
console.log(rows.filter((r) => !r.ok).map((r) => `${r.id}: ${r.route} (gold ${r.gold}) ${r.stopped_at ?? ""}`).join("\n"));
