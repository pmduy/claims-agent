// S01 — spec checks for every skill folder under .claude/skills (and S02 size budget).
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { p } from "../../src/lib/paths.mjs";

const root = p(".claude/skills");
let failed = 0;
for (const dir of readdirSync(root)) {
  const file = p(".claude/skills", dir, "SKILL.md");
  const checks = [];
  const add = (name, ok, detail = "") => checks.push({ name, ok, detail });
  if (!existsSync(file)) { add("SKILL.md exists", false); report(dir, checks); continue; }
  const text = readFileSync(file, "utf8");
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  add("front matter present", !!fm);
  const get = (k) => fm?.[1].match(new RegExp(`^${k}:\\s*(.*)$`, "m"))?.[1].trim() ?? "";
  const name = get("name");
  const desc = get("description");
  add("name: lowercase letters, digits, hyphens", /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name), name);
  add("name ≤ 64 chars", name.length <= 64, `${name.length}`);
  add('name has no reserved word ("anthropic", "claude")', !/anthropic|claude/.test(name));
  add("name matches folder", name === dir, `${name} vs ${dir}`);
  add("description non-empty, ≤ 1024 chars", desc.length > 0 && desc.length <= 1024, `${desc.length}/1024`);
  add("description has no XML tags", !/<[^>]+>/.test(desc));
  add("description says when to use", /Dùng khi|Use when/i.test(desc));
  add("description says when not to use", /Không dùng|Do not use/i.test(desc));
  const lines = text.split("\n").length;
  add("SKILL.md < 500 lines (S02)", lines < 500, `${lines} lines`);
  for (const ref of text.matchAll(/\]\(([^)]+\.md)\)/g)) add(`link resolves: ${ref[1]}`, existsSync(p(".claude/skills", dir, ref[1])));
  report(dir, checks);
}
function report(dir, checks) {
  const bad = checks.filter((c) => !c.ok);
  failed += bad.length;
  console.log(`${bad.length ? "FAIL" : "PASS"} ${dir}`);
  for (const c of checks) console.log(`  ${c.ok ? "✓" : "✗"} ${c.name}${c.detail ? ` (${c.detail})` : ""}`);
}
process.exit(failed ? 1 : 0);
