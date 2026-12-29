// Agentic RAG (AG17), run by code so it costs nothing: split a multi-part question into
// sub-questions, search each, re-query with a rewritten query when the evidence is thin, and stop
// per sub-question when it has ≥ 2 distinct sources above the bar OR the search budget is spent.
// The search tool here is the same `search()` the model-driven agent gets as `search_handbook`.
import { search } from "./index.mjs";
import { extractive, NOT_FOUND } from "./answer.mjs";

export const STOP = { minSources: 2, budget: 6, minScore: 0.55 };

// Domain synonyms for the re-query step (customer words → handbook words)
const REWRITE = [[/đền|đền bù/gi, "bồi thường"], [/xe hơi|ô tô|oto/gi, "xe cơ giới"], [/nằm viện/gi, "điều trị nội trú"], [/khám bệnh/gi, "điều trị ngoại trú"], [/bao lâu|mấy ngày/gi, "thời hạn"], [/giấy tờ/gi, "hồ sơ"]];

export function splitQuestion(q) {
  // split on "?", ";", sentence ends, and ", và / , còn / , đồng thời" (a bare "và" joins nouns, so it is kept)
  const parts = q.split(/\?|;|\.\s|,\s*(?:và|còn|đồng thời)\s+/i).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
  return parts.length ? parts : [q];
}

export function agenticSearch(question, { product, stop = STOP, log = () => {} } = {}) {
  const subs = splitQuestion(question);
  let used = 0;
  const trace = [];
  const out = subs.map((sq) => {
    const found = new Map();
    let query = sq;
    for (let round = 0; used < stop.budget; round++) {
      used++;
      const r = search(query, { k: 3, product });
      for (const c of r.results) if (c.score >= stop.minScore && !found.has(c.id)) found.set(c.id, c);
      trace.push({ sub: sq, round, query, got: r.results.map((c) => `${c.id}:${c.score}`), sources: found.size, used });
      log(`  [${used}/${stop.budget}] "${query}" → ${r.results.map((c) => c.id).join(", ")} (đủ nguồn: ${found.size}/${stop.minSources})`);
      if (found.size >= stop.minSources) break;
      const rewritten = REWRITE.reduce((s, [re, to]) => s.replace(re, to), query);
      if (rewritten === query || round >= 1) break; // nothing new to try: stop instead of looping
      query = rewritten;
    }
    const chunks = [...found.values()];
    const ans = chunks.length ? extractive(sq, chunks) : { found: false, quotes: [], answer: NOT_FOUND };
    return { sub: sq, sources: chunks.map((c) => c.id), stop: found.size >= stop.minSources ? "enough_sources" : used >= stop.budget ? "budget_spent" : "no_better_query", ...ans };
  });
  return { question, subs: out, searches: used, trace };
}
