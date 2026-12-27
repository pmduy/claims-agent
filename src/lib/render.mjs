// Versioned prompt templates with strict rendering (PE 18).
// - A template is prompts/<id>/<version>.md with front matter and two parts: === SYSTEM === and === USER ===.
// - A missing variable raises; an unused variable raises (catches typos).
// - Every variable is XML-escaped unless the caller lists it in `trusted` (repo-owned content only).
// - Every render returns id, version and a content hash, which the LLM wrapper logs on each call.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { p } from "./paths.mjs";

export function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function parseTemplate(text, source = "inline") {
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!fm) throw new Error(`${source}: missing front matter`);
  const meta = Object.fromEntries(
    fm[1].split("\n").filter(Boolean).map((l) => {
      const i = l.indexOf(":");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
  );
  for (const k of ["id", "version"]) if (!meta[k]) throw new Error(`${source}: front matter needs "${k}"`);
  const body = text.slice(fm[0].length);
  const m = body.match(/=== SYSTEM ===\n([\s\S]*?)\n=== USER ===\n([\s\S]*)$/);
  if (!m) throw new Error(`${source}: needs "=== SYSTEM ===" then "=== USER ===" sections`);
  const hash = createHash("sha256").update(text).digest("hex").slice(0, 12);
  return { ...meta, system: m[1].trim(), user: m[2].trim(), hash };
}

export function loadTemplate(id, version) {
  const file = p("prompts", id, `${version}.md`);
  return parseTemplate(readFileSync(file, "utf8"), file);
}

function fill(part, vars, trusted, used, where) {
  return part.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_, key) => {
    if (!Object.hasOwn(vars, key) || vars[key] === undefined || vars[key] === null) {
      throw new Error(`Missing template variable "${key}" in ${where}`);
    }
    used.add(key);
    return trusted.includes(key) ? String(vars[key]) : escapeXml(vars[key]);
  });
}

export function render(template, vars, { trusted = [] } = {}) {
  const where = `${template.id}@${template.version}`;
  const used = new Set();
  const system = fill(template.system, vars, trusted, used, where);
  const user = fill(template.user, vars, trusted, used, where);
  const unused = Object.keys(vars).filter((k) => !used.has(k));
  if (unused.length) throw new Error(`Unused template variable(s) ${unused.join(", ")} in ${where}`);
  return { id: template.id, version: template.version, hash: template.hash, system, user };
}
