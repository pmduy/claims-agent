// R01 index + retriever, all local (no API): BM25 over syllables + bigrams (exact words, numbers,
// clause ids) and a sparse TF-IDF vector over character 3/4-grams (fuzzy match: typos, missing
// diacritics). The char-gram vector is a cheap stand-in for dense embeddings — it matches surface
// form, not meaning; see docs/RAG.md for when to swap in a real embedding model.
// Modes: bm25 · vector · hybrid (reciprocal rank fusion) · hybrid_rerank (hybrid + a feature reranker).
// Filters: product (auto/health; "all" docs always pass), asOf (drop documents not yet in force).
import { readFileSync, writeFileSync } from "node:fs";
import { p } from "../lib/paths.mjs";
import { chunkDocs } from "./corpus.mjs";
import { terms, charGrams, contentWords, topicWords, words, numbersIn, squash } from "./text.mjs";

const K1 = 1.2, B = 0.75, RRF_K = 60;
const tf = (arr) => arr.reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map());
const indexText = (c) => `${c.context}. ${c.text}`;

export function buildIndex(chunks = chunkDocs()) {
  const N = chunks.length;
  const docTerms = chunks.map((c) => tf(terms(indexText(c))));
  const docGrams = chunks.map((c) => tf(charGrams(indexText(c))));
  const df = new Map(), gdf = new Map();
  for (const m of docTerms) for (const t of m.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  for (const m of docGrams) for (const g of m.keys()) gdf.set(g, (gdf.get(g) ?? 0) + 1);
  const lens = docTerms.map((m) => [...m.values()].reduce((a, b) => a + b, 0));
  const avgdl = lens.reduce((a, b) => a + b, 0) / N;
  const gidf = (g) => Math.log((N + 1) / ((gdf.get(g) ?? 0) + 1)) + 1;
  const vectors = docGrams.map((m) => normalise([...m].map(([g, n]) => [g, (1 + Math.log(n)) * gidf(g)])));
  return { version: 1, built_at: new Date().toISOString(), N, avgdl, chunks, docTerms: docTerms.map((m) => Object.fromEntries(m)), lens, df: Object.fromEntries(df), gdf: Object.fromEntries(gdf), vectors };
}

function normalise(pairs) {
  const n = Math.sqrt(pairs.reduce((a, [, w]) => a + w * w, 0)) || 1;
  return Object.fromEntries(pairs.map(([g, w]) => [g, w / n]));
}

export const INDEX_FILE = p("data/kb/index.json");
export function saveIndex(ix, file = INDEX_FILE) { writeFileSync(file, JSON.stringify(ix)); return file; }
let cached;
export function loadIndex(file = INDEX_FILE) {
  if (cached?.file === file) return cached.ix;
  let ix;
  try { ix = JSON.parse(readFileSync(file, "utf8")); } catch { ix = buildIndex(); }
  cached = { file, ix };
  return ix;
}

function bm25(ix, q) {
  const qt = [...new Set(terms(q))];
  return ix.chunks.map((_, i) => {
    let s = 0;
    const m = ix.docTerms[i];
    for (const t of qt) {
      const f = m[t];
      if (!f) continue;
      const idf = Math.log(1 + (ix.N - ix.df[t] + 0.5) / (ix.df[t] + 0.5));
      s += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + (B * ix.lens[i]) / ix.avgdl));
    }
    return s;
  });
}

function cosine(ix, q) {
  const N = ix.N;
  const qv = normalise([...tf(charGrams(q))].map(([g, n]) => [g, (1 + Math.log(n)) * (Math.log((N + 1) / ((ix.gdf[g] ?? 0) + 1)) + 1)]));
  return ix.vectors.map((v) => { let s = 0; for (const g in qv) if (v[g]) s += qv[g] * v[g]; return s; });
}

const rankOf = (scores) => { const order = scores.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]); const r = new Array(scores.length); order.forEach(([, i], k) => (r[i] = k)); return r; };

/** Reranker features that the first stage does not use: query words in the section title,
 *  query bigram phrases found verbatim, numbers in common. */
function rerankFeatures(c, q) {
  const qw = new Set(contentWords(q));
  const title = new Set(contentWords(c.section + " " + c.doc_title));
  const titleHit = qw.size ? [...qw].filter((w) => title.has(w)).length / qw.size : 0;
  const qb = []; const w = words(q); for (let i = 0; i + 1 < w.length; i++) qb.push(`${w[i]} ${w[i + 1]}`);
  const body = ` ${squash(c.text)} `;
  const phrase = qb.length ? qb.filter((b) => body.includes(` ${b} `)).length / qb.length : 0;
  const qn = numbersIn(q); const cn = new Set(numbersIn(c.text));
  const num = qn.length ? qn.filter((n) => cn.has(n)).length / qn.length : 0;
  return { titleHit, phrase, num };
}

/**
 * @returns {{results: Array<chunk & {score:number, bm25:number, cos:number}>, confidence:{coverage:number, cos:number}}}
 */
export function search(query, { k = 3, mode = "hybrid_rerank", product, asOf, ix = loadIndex() } = {}) {
  const keep = ix.chunks.map((c) => (!product || c.product === product || c.product === "all") && (!asOf || c.effective_date <= asOf));
  const b = bm25(ix, query), v = cosine(ix, query);
  const rb = rankOf(b.map((s, i) => (keep[i] ? s : -1))), rv = rankOf(v.map((s, i) => (keep[i] ? s : -1)));
  let score;
  if (mode === "bm25") score = b;
  else if (mode === "vector") score = v;
  else {
    score = ix.chunks.map((_, i) => 1 / (RRF_K + rb[i]) + 1 / (RRF_K + rv[i]));
    if (mode === "hybrid_rerank") {
      const top = rankOf(score.map((s, i) => (keep[i] ? s : -1)));
      const max = Math.max(...score);
      score = score.map((s, i) => {
        if (top[i] >= 15) return s / max * 0.5;
        const f = rerankFeatures(ix.chunks[i], query);
        return (s / max) * 0.55 + f.titleHit * 0.2 + f.phrase * 0.2 + f.num * 0.05;
      });
    }
  }
  const results = ix.chunks.map((c, i) => ({ ...c, score: +score[i].toFixed(4), bm25: +b[i].toFixed(3), cos: +v[i].toFixed(3), _i: i }))
    .filter((r) => keep[r._i]).sort((x, y) => y.score - x.score).slice(0, k).map(({ _i, ...r }) => r);
  // retrieval confidence for the abstain gate: how much of the question the best chunk covers
  // checked against the union of the top-k chunks: the right chunk is often 2nd or 3rd
  const top = results[0];
  const qw = [...new Set(topicWords(query))];
  const tw = new Set(results.flatMap((r) => contentWords(indexText(r))));
  // IDF-weighted: an unmatched rare word ("xe máy", "phí") weighs more than an unmatched common one;
  // a word the corpus never contains gets the highest weight
  const idf = (w) => Math.log(1 + (ix.N + 1) / ((ix.df[w] ?? 0) + 0.5));
  const total = qw.reduce((a, w) => a + idf(w), 0);
  const coverage = total ? qw.filter((w) => tw.has(w)).reduce((a, w) => a + idf(w), 0) / total : 0;
  const missing = qw.filter((w) => !tw.has(w));
  return { results, confidence: { coverage: +coverage.toFixed(3), cos: top?.cos ?? 0, missing } };
}
