// Build docs/week4-sim.html: Vietnamese interactive explainer for Week 4 with REAL data from this repo.
// node docs/sim/build-week4.mjs   (offline, 0 đ)
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { p } from "../../src/lib/paths.mjs";

process.env.CLAIMS_DATA_FILE = p("data/samples/test-claims.jsonl");
const { runIntake } = await import("../../src/workflow/intake.mjs");
const { assessClaim } = await import("../../src/workflow/parallel.mjs");
const { chunkDocs } = await import("../../src/rag/corpus.mjs");
const { loadClaims } = await import("../../src/lib/data.mjs");
const traceDir = mkdtempSync(join(tmpdir(), "sim-"));

const claims = loadClaims();
const wf = [];
for (const c of claims) {
  const r = await runIntake(c.claim_id, { traceDir });
  const par = await assessClaim(c.claim_id);
  wf.push({ id: c.claim_id, policy: c.policy_id, text: c.notice_text, route: r.route, stopped_at: r.stopped_at, stop_code: r.stop_code ?? null, steps: r.steps.map((s) => ({ step: s.step, gate: s.gate, note: s.note, ms: s.ms ?? 0 })), letter: r.letter ?? null,
    par: { route: par.route, reasons: par.reasons, conflicts: par.conflicts, rubric: par.rubric, branches: par.branches.map((b) => ({ branch: b.branch, status: b.status, ms: b.ms, note: b.note })) } });
}
const w01 = JSON.parse(readFileSync(p("evals/w01-workflow/results/w01-latest.json"), "utf8"));
const w02 = JSON.parse(readFileSync(p("evals/w02-parallel/results/w02-online.json"), "utf8"));
const r02off = JSON.parse(readFileSync(p("evals/r02-groundedness/results/r02-extractive.json"), "utf8"));
const r02ds = JSON.parse(readFileSync(p("evals/r02-groundedness/results/r02-deepseek-n32.json"), "utf8"));
const chunks = chunkDocs().map((c) => ({ id: c.id, t: c.doc_title, s: c.section, x: c.text, p: c.product, d: c.effective_date, sb: c.superseded_by ?? null, sp: c.supersedes ?? null }));
const skillLog = readFileSync(p("evals/h02-skills/runs/demo/trace.jsonl"), "utf8").trim().split("\n").map((l) => { const { trace_id, run_id, ts, ...e } = JSON.parse(l); return e; });

const DATA = {
  wf, router: w01.router_rows.map(({ id, gold, label, confidence, branch, reasons }) => ({ id, gold, label, confidence, branch, reasons, text: readFileSync(p("evals/w01-workflow/router-cases.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((x) => x.id === id).text })),
  w01: w01.workflow, w02: { results: w02.results, S: w02.subset_S, C: w02.rows.C, D: w02.rows.D, E: w02.rows.E },
  r02: { off: { retrieval: r02off.retrieval, generation: r02off.generation }, ds: { generation: r02ds.generation, cost: r02ds.cost_usd, tokens: r02ds.tokens } },
  chunks, skillLog,
};
const tpl = readFileSync(p("docs/sim/template-week4.html"), "utf8");
writeFileSync(p("docs/week4-sim.html"), tpl.replace("/*__DATA__*/null", JSON.stringify(DATA).replace(/</g, "\\u003c")));
console.log(`docs/week4-sim.html · ${wf.length} claims · ${chunks.length} chunks · ${skillLog.length} skill events`);
