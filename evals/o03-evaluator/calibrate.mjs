// AG12 — calibrate the evaluator against human ratings.
//   node evals/o03-evaluator/calibrate.mjs build   → rating-set.json + rate.html (drafts from eval runs, blind: no model score shown)
//   node evals/o03-evaluator/calibrate.mjs score human-ratings.json → agreement report (needs ≥30 ratings)
// The human ratings must come from people (adjuster / mentor). Nothing here generates them.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { p } from "../../src/lib/paths.mjs";

const [cmd, file] = process.argv.slice(2);
const DIR = p("evals/o03-evaluator");

if (cmd === "build") {
  const items = [];
  for (const tag of readdirSync(p("evals/o01-routing/runs"))) {
    const res = path.join(p("evals/o01-routing/runs"), tag, "results.json");
    if (!existsSync(res)) continue;
    for (const row of JSON.parse(readFileSync(res, "utf8")).rows) {
      const rd = path.join(p("runs"), row.routed.run_id, "result.json");
      if (!existsSync(rd)) continue;
      const r = JSON.parse(readFileSync(rd, "utf8"));
      (r.drafts ?? []).forEach((memo, i) => items.push({ key: `${row.routed.run_id}#${i + 1}`, request: row.request, evidence: r.subtasks, memo, judge: { total: r.rounds[i]?.score, parts: r.rounds[i]?.parts } }));
    }
  }
  const blind = items.map(({ judge, ...x }) => x);
  writeFileSync(path.join(DIR, "rating-set.json"), JSON.stringify(items, null, 1));
  const html = readFileSync(path.join(DIR, "rate.template.html"), "utf8").replace("/*DATA*/[]", JSON.stringify(blind));
  writeFileSync(path.join(DIR, "rate.html"), html);
  console.log(`${items.length} bản nháp → rating-set.json, rate.html (mở bằng trình duyệt, chấm, bấm Tải về)`);
} else if (cmd === "score") {
  const set = new Map(JSON.parse(readFileSync(path.join(DIR, "rating-set.json"), "utf8")).map((x) => [x.key, x]));
  const human = JSON.parse(readFileSync(file, "utf8")).ratings.filter((h) => set.has(h.key));
  if (human.length < 30) console.log(`Cảnh báo: mới có ${human.length} điểm người chấm; AG12 cần 30–50.`);
  const pairs = human.map((h) => ({ h: h.overall / 5, m: set.get(h.key).judge.total, pass_h: h.overall >= 4, pass_m: set.get(h.key).judge.total >= 0.8 }));
  const rank = (xs) => { const s = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); const r = Array(xs.length); s.forEach(([, i], k) => (r[i] = k)); return r; };
  const corr = (a, b) => { const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n; let c = 0, va = 0, vb = 0; for (let i = 0; i < n; i++) { c += (a[i] - ma) * (b[i] - mb); va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; } return c / Math.sqrt(va * vb); };
  const agree = pairs.filter((x) => x.pass_h === x.pass_m).length / pairs.length;
  const fp = pairs.filter((x) => x.pass_m && !x.pass_h).length;
  const report = { n: pairs.length, spearman: Number(corr(rank(pairs.map((x) => x.h)), rank(pairs.map((x) => x.m))).toFixed(3)), pass_fail_agreement: Number(agree.toFixed(3)), judge_passes_human_fails: fp, note: "Nếu judge cho qua mà người đánh trượt nhiều → nâng ngưỡng hoặc sửa rubric; tính lại sau mỗi lần đổi prompt/model judge." };
  writeFileSync(path.join(DIR, "calibration-report.json"), JSON.stringify(report, null, 2));
  console.log(report);
} else console.log("dùng: build | score <human-ratings.json>");
