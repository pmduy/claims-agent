// R02 eval: retrieval (recall@k, precision@k, MRR per mode) + generation (faithfulness, citation
// accuracy, answer correctness, abstention) on evals/r02-groundedness/questions.jsonl.
// Default is offline (0 đ). `--gen deepseek --limit N` runs N questions through deepseek-flash.
// Gate thresholds were picked on split=dev; the test split is reported separately and never tuned on.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { p } from "../../src/lib/paths.mjs";
import { search } from "../../src/rag/index.mjs";
import { answer, NOT_FOUND } from "../../src/rag/answer.mjs";
import { fold } from "../../src/rag/text.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const GEN = arg("gen", "extractive");
const LIMIT = Number(arg("limit", 0));
const K = Number(arg("k", 3));
const QS = readFileSync(p("evals/r02-groundedness/questions.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const PRICE = { in: 0.27, hit: 0.07, out: 1.1 };

function retrieval(mode, qs) {
  const rows = qs.filter((q) => q.answerable).map((q) => {
    const ids = search(q.question, { k: K, mode }).results.map((r) => r.id);
    const gold = new Set(q.gold);
    const hits = ids.filter((id) => gold.has(id));
    const first = ids.findIndex((id) => gold.has(id));
    return { id: q.id, recall: hits.length ? 1 : 0, recallAll: hits.length / Math.min(gold.size, K), precision: hits.length / K, rr: first < 0 ? 0 : 1 / (first + 1), ids };
  });
  const avg = (f) => +(rows.reduce((a, r) => a + r[f], 0) / rows.length).toFixed(3);
  return { mode, n: rows.length, hit_at_k: avg("recall"), recall_at_k: avg("recallAll"), precision_at_k: avg("precision"), mrr: avg("rr"), misses: rows.filter((r) => !r.recall).map((r) => `${r.id}→${r.ids[0]}`) };
}

const matchesMust = (text, must) => must.every((m) => m.split("|").some((alt) => fold(text).includes(alt)));

async function generation(qs) {
  let chat;
  if (GEN === "deepseek") ({ deepseekChat: chat } = await import("../../src/lib/providers/deepseek.mjs"));
  const rows = [];
  for (const q of qs) {
    const r = await answer(q.question, { gen: GEN, k: K, chat });
    const goldSet = new Set(q.gold);
    const cited = r.verify?.cited ?? [];
    rows.push({
      id: q.id, split: q.split, type: q.type, answerable: q.answerable, found: r.found,
      faithful: r.found ? r.verify.ok : null,                                    // code check: verbatim quotes, retrieved ids, numbers in cited chunks
      citation_ok: r.found && q.answerable ? cited.some((c) => goldSet.has(c)) : null, // cites a gold chunk
      correct: q.answerable ? r.found && matchesMust(r.answer, q.must) : !r.found,  // keyword check vs labelled answer / correct abstention
      abstained_by: r.abstained_by ?? (r.found ? null : "generator"), answer: r.answer, usage: r.usage, ms: r.ms, problems: r.verify?.problems ?? [],
    });
  }
  return rows;
}

function summarise(rows) {
  const ans = rows.filter((r) => r.answerable), un = rows.filter((r) => !r.answerable);
  const found = rows.filter((r) => r.found);
  const pct = (a, b) => (b ? +(a / b).toFixed(3) : null);
  return {
    n: rows.length,
    answer_correct: pct(ans.filter((r) => r.correct).length, ans.length),
    answered_rate: pct(ans.filter((r) => r.found).length, ans.length),
    faithfulness: pct(found.filter((r) => r.faithful).length, found.length),
    citation_accuracy: pct(ans.filter((r) => r.citation_ok).length, ans.filter((r) => r.found).length),
    abstain_correct: pct(un.filter((r) => !r.found).length, un.length),
    false_abstain: ans.filter((r) => !r.found).map((r) => r.id),
    hallucinated_on_unanswerable: un.filter((r) => r.found).map((r) => r.id),
  };
}

const qs = LIMIT ? QS.filter((q) => q.split === "test").slice(0, LIMIT) : QS;
const modes = ["bm25", "vector", "hybrid", "hybrid_rerank"];
const ret = { dev: modes.map((m) => retrieval(m, QS.filter((q) => q.split === "dev"))), test: modes.map((m) => retrieval(m, QS.filter((q) => q.split === "test"))) };
const rows = await generation(qs);
const gen = { dev: summarise(rows.filter((r) => r.split === "dev")), test: summarise(rows.filter((r) => r.split === "test")) };
const tok = rows.reduce((a, r) => ({ in: a.in + (r.usage?.prompt_tokens ?? 0), hit: a.hit + (r.usage?.cache_hit ?? 0), out: a.out + (r.usage?.completion_tokens ?? 0) }), { in: 0, hit: 0, out: 0 });
const cost = ((tok.in - tok.hit) * PRICE.in + tok.hit * PRICE.hit + tok.out * PRICE.out) / 1e6;

const out = { at: new Date().toISOString(), gen: GEN, k: K, questions: qs.length, unanswerable_share: +(QS.filter((q) => !q.answerable).length / QS.length).toFixed(3), retrieval: ret, generation: gen, tokens: tok, cost_usd: +cost.toFixed(5), rows };
mkdirSync(p("evals/r02-groundedness/results"), { recursive: true });
const name = `r02-${GEN}${LIMIT ? `-n${LIMIT}` : ""}`;
writeFileSync(p("evals/r02-groundedness/results", `${name}.json`), JSON.stringify(out, null, 2));

const tbl = (rs) => ["| mode | hit@k | recall@k | precision@k | MRR | trượt |", "|---|---|---|---|---|---|", ...rs.map((r) => `| ${r.mode} | ${r.hit_at_k} | ${r.recall_at_k} | ${r.precision_at_k} | ${r.mrr} | ${r.misses.join(", ") || "—"} |`)].join("\n");
const g = (s) => `| ${s.n} | ${s.answer_correct} | ${s.faithfulness} | ${s.citation_accuracy} | ${s.abstain_correct} | ${s.false_abstain.join(", ") || "—"} | ${s.hallucinated_on_unanswerable.join(", ") || "—"} |`;
const md = `# R02: kết quả eval RAG (${GEN}, k=${K})

Chạy lúc ${out.at}. ${qs.length} câu hỏi, ${(out.unanswerable_share * 100).toFixed(0)}% không có đáp án trong tài liệu. Chi phí: $${out.cost_usd} (${tok.in} token vào, ${tok.out} token ra).

## Truy xuất (chỉ câu có đáp án)

Dev (dùng để chỉnh):

${tbl(ret.dev)}

Test (không chỉnh theo):

${tbl(ret.test)}

## Sinh câu trả lời (${GEN}, mode hybrid_rerank)

| split | n | trả lời đúng | bám nguồn (faithfulness) | trích đúng nguồn | từ chối đúng câu không có đáp án | từ chối nhầm | bịa với câu không có đáp án |
|---|---|---|---|---|---|---|---|
${gen.dev.n ? `| dev ${g(gen.dev).slice(1)}\n` : ""}${gen.test.n ? `| test ${g(gen.test).slice(1)}` : ""}

## Từng câu

| id | split | loại | found | bám nguồn | đúng | câu trả lời (rút gọn) |
|---|---|---|---|---|---|---|
${rows.map((r) => `| ${r.id} | ${r.split} | ${r.type} | ${r.found} | ${r.faithful ?? "—"} | ${r.correct ? "✓" : "✗"} | ${r.answer.replace(/\|/g, "/").slice(0, 110)} |`).join("\n")}
`;
writeFileSync(p("evals/r02-groundedness/results", `${name}.md`), md);
console.log(JSON.stringify({ retrieval_test: ret.test.map(({ mode, hit_at_k, recall_at_k, mrr, misses }) => ({ mode, hit_at_k, recall_at_k, mrr, misses })), generation: gen, cost_usd: out.cost_usd }, null, 1));
