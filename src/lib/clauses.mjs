// Clause retrieval over one policy. Week 1: keyword overlap (enough for 6–8 clauses).
// Week 3 (RAG, R01–R02) replaces search() behind the same signature and adds an eval.
import { escapeXml } from "./render.mjs";

const fold = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
const tokens = (s) => fold(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1);

export function searchClauses(policy, query, k = 5) {
  const q = new Set(tokens(query));
  return policy.clauses
    .map((c) => {
      const words = tokens(`${c.title} ${c.text}`);
      const hits = words.filter((w) => q.has(w)).length;
      return { clause: c, score: hits / Math.sqrt(words.length) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ clause, score }) => ({ ...clause, score: Number(score.toFixed(3)) }));
}

/** Scope, exclusions and the claim-specific hits; the scope/exclusion clauses are always included. */
export function clausesForClaim(policy, extraction, noticeText, k = 4) {
  const always = policy.clauses.filter((c) => /Phạm vi|Loại trừ/.test(c.title));
  const hits = searchClauses(policy, `${extraction.incident_type} ${noticeText}`, k);
  const seen = new Set();
  return [...always, ...hits].filter((c) => (seen.has(c.id) ? false : seen.add(c.id)));
}

export function clausesToXml(clauses) {
  return clauses
    .map((c) => `<clause id="${escapeXml(c.id)}" title="${escapeXml(c.title)}" effective_date="${escapeXml(c.effective_date)}">\n${escapeXml(c.text)}\n</clause>`)
    .join("\n");
}
