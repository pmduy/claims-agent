// Load the approved corpus (data/kb/HD-*.md + policy wordings) and cut it into chunks that keep
// their source: chunk id "HD-03:nhan-dien-thuy-kich", doc id, title, section, date, product, version.
// Structure-aware: one chunk per "##" section (or per policy clause); long sections are split by
// sentence with one sentence of overlap. Each chunk also gets a context prefix (doc title › section)
// that is indexed with it ("contextual chunk enrichment", done in code, no model call).
import { readFileSync, readdirSync } from "node:fs";
import { p } from "../lib/paths.mjs";
import { slug, sentences, words } from "./text.mjs";

const MAX_WORDS = 120;

function frontMatter(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error("missing front matter");
  const meta = Object.fromEntries(m[1].split("\n").map((l) => l.match(/^(\w+):\s*(.*)$/)).filter(Boolean).map(([, k, v]) => [k, v.trim()]));
  return { meta, body: md.slice(m[0].length) };
}

/** Markdown handbook → sections. */
function handbookDocs(dir = p("data/kb")) {
  return readdirSync(dir).filter((f) => /^HD-\d+.*\.md$/.test(f)).sort().map((f) => {
    const { meta, body } = frontMatter(readFileSync(`${dir}/${f}`, "utf8"));
    for (const k of ["id", "title", "product", "effective_date"]) if (!meta[k]) throw new Error(`${f}: front matter needs ${k}`);
    const sections = [];
    let cur = null;
    for (const line of body.split("\n")) {
      if (/^# /.test(line)) continue;
      const h = line.match(/^## (.+)$/);
      if (h) { cur = { title: h[1].trim(), text: "" }; sections.push(cur); continue; }
      if (cur && line.trim()) cur.text += (cur.text ? "\n" : "") + line.trim();
    }
    return { ...meta, file: `data/kb/${f}`, kind: "handbook", sections };
  });
}

/** Policy wordings: one template per product (POL-AUTO-001 / POL-HEALTH-001 share clauses with their siblings). */
function policyDocs() {
  return [["QT-XE", "POL-AUTO-001", "Quy tắc bảo hiểm vật chất xe cơ giới (điều khoản hợp đồng)"], ["QT-SK", "POL-HEALTH-001", "Quy tắc bảo hiểm sức khoẻ (điều khoản hợp đồng)"]].map(([id, pol, title]) => {
    const d = JSON.parse(readFileSync(p("data/policies", `${pol}.json`), "utf8"));
    return { id, title, product: d.product, effective_date: d.clauses[0].effective_date, version: "1.0", file: `data/policies/${pol}.json`, kind: "policy",
      sections: d.clauses.map((c) => ({ title: `${c.id} ${c.title}`, text: c.text, key: c.id })) };
  });
}

export function loadDocs() {
  return [...handbookDocs(), ...policyDocs()];
}

export function chunkDocs(docs = loadDocs()) {
  const chunks = [];
  for (const d of docs) {
    for (const s of d.sections) {
      const base = `${d.id}:${s.key ?? slug(s.title)}`;
      const parts = splitLong(s.text);
      parts.forEach((text, i) => chunks.push({
        id: parts.length > 1 ? `${base}#${i + 1}` : base,
        doc_id: d.id, doc_title: d.title, section: s.title, text,
        product: d.product, effective_date: d.effective_date, version: d.version ?? "1.0", kind: d.kind, source: d.file,
        supersedes: d.supersedes ?? null,
        context: `${d.title} › ${s.title}`,
      }));
    }
  }
  // mark the chunk a newer document replaces, so answers can prefer the most recent rule
  for (const c of chunks) if (c.supersedes) for (const old of chunks) if (old.id === c.supersedes || old.id.startsWith(`${c.supersedes}#`)) old.superseded_by = c.doc_id;
  return chunks;
}

function splitLong(text) {
  if (words(text).length <= MAX_WORDS) return [text];
  const sents = sentences(text);
  const out = [];
  let cur = [];
  for (const s of sents) {
    cur.push(s);
    if (words(cur.join(" ")).length >= MAX_WORDS * 0.8) { out.push(cur.join(" ")); cur = [cur[cur.length - 1]]; }
  }
  if (cur.length > 1 || !out.length) out.push(cur.join(" "));
  return out;
}
