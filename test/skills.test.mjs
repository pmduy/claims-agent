import { test } from "node:test";
import assert from "node:assert/strict";
import { p } from "../src/lib/paths.mjs";
import { createSkillLoader } from "../src/agent/runtime/skills.mjs";

const make = () => { const ev = []; const l = createSkillLoader({ dirs: [p(".claude/skills"), p("evals/h02-skills/fixtures/skills")], emit: (type, d) => ev.push({ type, ...d }) }); return { l, ev }; };

test("level 1: only valid skills are indexed; each broken one is a traced error", () => {
  const { l, ev } = make();
  assert.deepEqual(l.index.map((s) => s.name).sort(), ["claims-triage", "kb-lookup"]);
  const errs = ev.filter((e) => e.type === "skill_error" && e.level === 1).map((e) => e.skill).sort();
  assert.deepEqual(errs, ["Broken_Skill", "no-frontmatter", "wrong-name"]);
  assert.match(l.metadataBlock(), /<skill name="kb-lookup">/);
  assert.doesNotMatch(l.metadataBlock(), /Quy trình mặc định/, "SKILL.md bodies are not in level 1");
});

test("selection picks the matching skill, or none", () => {
  const { l } = make();
  assert.equal(l.select("Xử lý giúp tôi hồ sơ CLM-002"), "claims-triage");
  assert.equal(l.select("Thời hạn trả lời khách hàng theo quy định là bao lâu?"), "kb-lookup");
  assert.equal(l.select("Viết giúp tôi một bài thơ"), null);
});

test("level 2 loads the body and lists resources without loading them", () => {
  const { l, ev } = make();
  const r = l.load("kb-lookup");
  assert.ok(r.ok);
  assert.deepEqual(r.resources, ["references/citation-rules.md"]);
  assert.equal(ev.find((e) => e.type === "skill_loaded").resources_loaded, 0);
});

test("level 3 needs activation, stays inside the skill folder, and cannot run scripts", () => {
  const { l, ev } = make();
  assert.equal(l.readFile("kb-lookup", "references/citation-rules.md").ok, false, "not activated yet");
  l.load("kb-lookup");
  assert.ok(l.readFile("kb-lookup", "references/citation-rules.md").ok);
  assert.equal(l.readFile("kb-lookup", "../../../.env").ok, false);
  assert.equal(l.runScript("claims-triage", "scripts/get_claim.mjs").ok, false);
  assert.ok(ev.some((e) => e.type === "skill_error" && /escapes/.test(e.error)));
  assert.ok(ev.some((e) => e.type === "skill_error" && /no shell/.test(e.error)));
});
