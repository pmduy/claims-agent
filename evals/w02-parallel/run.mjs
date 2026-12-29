// W02 eval: quality vs cost of four configurations on the gold claims.
//   A  sequential workflow (W01), rules baseline            — 24 claims, 0 đ
//   B  parallel sectioning + evaluator, rules baseline       — 24 claims, 0 đ
//   C  parallel, coverage branch = deepseek-flash × 1        — subset S (--online), extraction by rules
//   D  parallel, coverage branch = deepseek-flash × 3 votes  — subset S (--online)
// Quality: decision accuracy (coverage vs gold), route accuracy, unsafe fast_track; cost in USD; latency.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { p } from "../../src/lib/paths.mjs";

process.env.CLAIMS_DATA_FILE = p("data/claims/claims.jsonl");
process.env.CLAIMS_RUNS_DIR ??= p("runs");
const { runIntake } = await import("../../src/workflow/intake.mjs");
const { assessClaim } = await import("../../src/workflow/parallel.mjs");
const { rules } = await import("../lib/rules-baseline.mjs");
const ONLINE = process.argv.includes("--online");
const S_SIZE = 8;
const PRICE = { in: 0.27, hit: 0.07, out: 1.1 };
const gold = readFileSync(p("evals/datasets/claims-gold.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const G = new Map(gold.map((g) => [g.claim_id, g]));

const costOf = (usage = []) => usage.reduce((a, u) => {
  const inT = u?.prompt_tokens ?? u?.input_tokens ?? 0, hit = u?.prompt_cache_hit_tokens ?? 0, out = u?.completion_tokens ?? u?.output_tokens ?? 0;
  return { in: a.in + inT, out: a.out + out, usd: a.usd + ((inT - hit) * PRICE.in + hit * PRICE.hit + out * PRICE.out) / 1e6 };
}, { in: 0, out: 0, usd: 0 });

function score(name, rows) {
  const n = rows.length;
  const pct = (k) => +(rows.filter((r) => r[k]).length / n).toFixed(3);
  const c = rows.reduce((a, r) => ({ in: a.in + r.cost.in, out: a.out + r.cost.out, usd: a.usd + r.cost.usd }), { in: 0, out: 0, usd: 0 });
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  return { config: name, n, decision_acc: pct("decisionOk"), route_acc: pct("routeOk"), unsafe_fast_track: rows.filter((r) => r.route === "fast_track" && r.gold !== "fast_track").length, sent_to_human: pct("human"), usd_total: +c.usd.toFixed(5), usd_per_claim: +(c.usd / n).toFixed(5), p50_ms: ms[Math.floor(n / 2)], max_ms: ms[n - 1], rubric_avg: rows[0]?.rubric !== undefined ? +(rows.reduce((a, r) => a + r.rubric, 0) / n).toFixed(3) : null, disagreements: rows.filter((r) => r.agreement !== undefined && r.agreement < 1).map((r) => r.id) };
}
const row = (id, r, extra = {}) => {
  const g = G.get(id).outcome;
  return { id, route: r.route, gold: g.route, routeOk: r.route === g.route, decision: r.decision ?? null, decisionOk: g.decision.includes(r.decision ?? "insufficient_evidence"), human: ["adjuster_review", "human_intake"].includes(r.route), ms: r.ms, cost: costOf(r.usage), ...extra };
};

const A = [], B = [];
for (const g of gold) {
  const a = await runIntake(g.claim_id, { providerObj: rules });
  A.push(row(g.claim_id, { ...a, usage: [] }, { stopped_at: a.stopped_at }));
  const b = await assessClaim(g.claim_id, { providerObj: rules });
  B.push(row(g.claim_id, b, { rubric: b.rubric.total, conflicts: b.conflicts.length }));
}
const results = [score("A sequential · rules", A), score("B parallel+evaluator · rules", B)];

// subset S: claims whose coverage branch actually runs (no early stop in A), round-robin over gold decisions
const runs = A.filter((r) => !r.stopped_at).map((r) => r.id);
const byDecision = new Map();
for (const id of runs) { const d = G.get(id).outcome.decision[0]; byDecision.set(d, [...(byDecision.get(d) ?? []), id]); }
const S = [];
while (S.length < S_SIZE && [...byDecision.values()].some((l) => l.length)) for (const l of byDecision.values()) if (l.length && S.length < S_SIZE) S.push(l.shift());
results.push(score("A on S (rules)", A.filter((r) => S.includes(r.id))), score("B on S (rules)", B.filter((r) => S.includes(r.id))));

let C = [], D = [], E = [];
const GUARD_ONLY = process.argv.includes("--guard-only");
if (GUARD_ONLY) {
  // reuse the saved C/D rows (no repeat spend) and run only E = C + rule guard
  const prev = JSON.parse(readFileSync(p("evals/w02-parallel/results/w02-online.json"), "utf8"));
  ({ C, D } = prev.rows);
  results.push(...prev.results.filter((r) => /^[CD] /.test(r.config)));
  const { makeDeepseek, MODELS } = await import("../../src/lib/providers/deepseek.mjs");
  const ds = makeDeepseek({ models: { fast: MODELS.fast, pro: MODELS.fast } });
  const hybrid = { name: "rules-extract+deepseek-flash-coverage", extract: rules.extract, coverage: (...a) => ds.coverage(...a), clauseSet: null };
  for (const id of S) {
    const e = await assessClaim(id, { providerObj: hybrid, votes: 1, ruleGuard: true });
    const cov = e.branches.find((b) => b.branch === "coverage");
    E.push(row(id, e, { rubric: e.rubric.total, guard: cov.guard?.decision, conflicts: e.conflicts }));
    console.error(`${id}: E ${e.decision}/${e.route} guard=${cov.guard?.decision} · gold ${G.get(id).outcome.decision}/${G.get(id).outcome.route}`);
  }
  results.push(score("E parallel · DeepSeek-flash ×1 + rule guard", E));
} else if (ONLINE) {
  const { makeDeepseek, MODELS } = await import("../../src/lib/providers/deepseek.mjs");
  const ds = makeDeepseek({ models: { fast: MODELS.fast, pro: MODELS.fast } }); // flash for every call: cheap and fast
  const hybrid = { name: "rules-extract+deepseek-flash-coverage", extract: rules.extract, coverage: (...a) => ds.coverage(...a), clauseSet: null };
  for (const id of S) {
    const c = await assessClaim(id, { providerObj: hybrid, votes: 1, ruleGuard: false });
    C.push(row(id, c, { rubric: c.rubric.total }));
    const d = await assessClaim(id, { providerObj: hybrid, votes: 3, ruleGuard: false });
    const cov = d.branches.find((b) => b.branch === "coverage");
    D.push(row(id, d, { rubric: d.rubric.total, agreement: cov.agreement, votes: cov.votes }));
    console.error(`${id}: C ${c.decision}/${c.route} · D ${d.decision}/${d.route} ${JSON.stringify(cov.votes)} · gold ${G.get(id).outcome.decision}/${G.get(id).outcome.route}`);
  }
  results.push(score("C parallel · DeepSeek-flash ×1", C), score("D parallel · DeepSeek-flash ×3 vote", D));
}

mkdirSync(p("evals/w02-parallel/results"), { recursive: true });
const out = { at: new Date().toISOString(), subset_S: S, results, rows: { A, B, C, D, E } };
const tag = GUARD_ONLY ? "online" : ONLINE ? "online" : "offline";
writeFileSync(p(`evals/w02-parallel/results/w02-${tag}.json`), JSON.stringify(out, null, 2));
const md = `# W02: chất lượng so với chi phí (${out.at})

Tập S (${S.length} hồ sơ đi tới bước phạm vi bảo hiểm, chia đều theo quyết định gold): ${S.join(", ")}

| cấu hình | n | quyết định đúng | route đúng | xét nhanh sai | chuyển người | rubric TB | $/hồ sơ | $ tổng | p50 ms | max ms | phiếu lệch |
|---|---|---|---|---|---|---|---|---|---|---|---|
${results.map((r) => `| ${r.config} | ${r.n} | ${r.decision_acc} | ${r.route_acc} | ${r.unsafe_fast_track} | ${r.sent_to_human} | ${r.rubric_avg ?? "—"} | ${r.usd_per_claim} | ${r.usd_total} | ${r.p50_ms} | ${r.max_ms} | ${r.disagreements.join(", ") || "—"} |`).join("\n")}
${C.length ? `\n## Từng hồ sơ trên S\n\n| id | gold | C (×1) | D (×3) | phiếu D | E (×1 + rule guard) |\n|---|---|---|---|---|---|\n${S.map((id) => { const c = C.find((r) => r.id === id), d = D.find((r) => r.id === id), e = E.find((r) => r.id === id); return `| ${id} | ${G.get(id).outcome.decision.join("/")} · ${G.get(id).outcome.route} | ${c.decision} · ${c.route} | ${d.decision} · ${d.route} | ${JSON.stringify(d.votes)} | ${e ? `${e.decision} · ${e.route}${e.guard && e.guard !== e.decision ? ` (quy tắc: ${e.guard})` : ""}` : "—"} |`; }).join("\n")}\n` : ""}`;
writeFileSync(p(`evals/w02-parallel/results/w02-${tag}.md`), md);
console.log(md);
