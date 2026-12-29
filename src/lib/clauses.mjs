// Clause retrieval over one policy. Week 1 was keyword overlap; Week 4 (R01) swaps in the same
// hybrid retriever as the handbook RAG (BM25 + char n-gram vectors + rerank, src/rag/index.mjs),
// behind the same signature. One small index per policy, built on first use (6–8 clauses: < 5 ms).
import { escapeXml } from "./render.mjs";
import { buildIndex, search } from "../rag/index.mjs";

const perPolicy = new Map();
function policyIndex(policy) {
  const key = `${policy.policy_id}:${policy.clauses.map((c) => c.id + c.effective_date).join(",")}`;
  if (!perPolicy.has(key)) {
    perPolicy.set(key, buildIndex(policy.clauses.map((c) => ({ id: c.id, doc_id: policy.policy_id, doc_title: policy.policy_id, section: c.title, text: c.text, product: policy.product ?? "all", effective_date: c.effective_date, context: c.title }))));
  }
  return perPolicy.get(key);
}

export function searchClauses(policy, query, k = 5) {
  const byId = new Map(policy.clauses.map((c) => [c.id, c]));
  return search(query, { k, ix: policyIndex(policy) }).results.map((r) => ({ ...byId.get(r.id), score: r.score }));
}

/** Scope, exclusions, waiting period and the claim-specific hits; the first three can decide a claim on their own, so they are always included. */
export function clausesForClaim(policy, extraction, noticeText, k = 4) {
  const always = policy.clauses.filter((c) => /Phạm vi|Loại trừ|Thời gian chờ/.test(c.title));
  const hits = searchClauses(policy, `${extraction.incident_type} ${noticeText}`, k);
  const seen = new Set();
  return [...always, ...hits].filter((c) => (seen.has(c.id) ? false : seen.add(c.id)));
}

export function clausesToXml(clauses) {
  return clauses
    .map((c) => `<clause id="${escapeXml(c.id)}" title="${escapeXml(c.title)}" effective_date="${escapeXml(c.effective_date)}">\n${escapeXml(c.text)}\n</clause>`)
    .join("\n");
}
