// H02 — skill loader for the home-made harness. Three levels, each one logged:
//   1. metadata   name + description of every skill, always in context (~100 tokens each)
//   2. SKILL.md   the body, loaded only when the skill is selected (activation)
//   3. resources  references/*, scripts/* — loaded one file at a time, only when a step asks for it
// A skill is instructions, not power: it can only use tools and permissions the harness gives
// (here: no shell, so scripts/ files can be read but never run; reads stay inside the skill folder).
// Every failure (bad frontmatter, unknown skill, path escape, script run) is a traced event.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { terms } from "../../rag/text.mjs";

// politeness / request words say nothing about which skill fits ("viết giúp tôi …")
const REQUEST_WORDS = new Set(["giup", "toi", "viet", "lam", "hay", "xin", "nhe", "vui", "long", "muon", "can", "mot", "dum", "voi"]);
const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const estTokens = (s) => Math.ceil(s.length / 3.5);

function parse(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { error: "missing frontmatter" };
  const fm = {};
  for (const line of m[1].split("\n")) { const kv = line.match(/^(\w[\w-]*):\s*(.*)$/); if (kv && kv[2]) fm[kv[1]] = kv[2].trim(); }
  return { fm, body: md.slice(m[0].length) };
}

/**
 * @param {{dirs:string[], emit:(type:string, data:object)=>void, allowScripts?:boolean}} o
 */
export function createSkillLoader({ dirs, emit = () => {}, allowScripts = false }) {
  const skills = new Map();
  const loaded = new Set();

  // ---- level 1: index metadata --------------------------------------------------------------
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const sdir = path.join(dir, name);
      if (!statSync(sdir).isDirectory()) continue;
      const file = path.join(sdir, "SKILL.md");
      if (!existsSync(file)) { emit("skill_error", { level: 1, skill: name, error: "no SKILL.md" }); continue; }
      const { fm, error } = parse(readFileSync(file, "utf8"));
      const problems = error ? [error] : [];
      if (fm) {
        if (!fm.name) problems.push("frontmatter has no name");
        else if (!NAME_RE.test(fm.name)) problems.push(`name "${fm.name}" is not kebab-case`);
        else if (fm.name !== name) problems.push(`name "${fm.name}" does not match folder "${name}"`);
        if (!fm.description) problems.push("frontmatter has no description");
        else if (fm.description.length > 1024) problems.push(`description is ${fm.description.length} chars (> 1024)`);
        if (/<[a-z/][^>]*>/i.test(fm.description ?? "")) problems.push("description contains XML tags");
      }
      if (problems.length) { emit("skill_error", { level: 1, skill: name, error: problems.join("; "), action: "skipped: not offered to the model" }); continue; }
      skills.set(fm.name, { name: fm.name, description: fm.description, dir: sdir, terms: new Set(terms(`${fm.name.replace(/-/g, " ")} ${fm.description}`)) });
    }
  }
  const index = [...skills.values()].map(({ name, description }) => ({ name, description }));
  emit("skill_index", { level: 1, found: index.map((s) => s.name), tokens: estTokens(JSON.stringify(index)) });

  return {
    index,
    /** Level-1 text for the system prompt. */
    metadataBlock: () => `<available_skills>\n${index.map((s) => `<skill name="${s.name}">${s.description}</skill>`).join("\n")}\n</available_skills>\nGọi load_skill(name) khi việc khớp mô tả của một skill.`,

    /** No-model stand-in for the model's choice: overlap of task terms with each description,
     *  minus the "Không dùng …" part. With a model, the model picks via load_skill and this only logs. */
    select(task, { threshold = 0.12 } = {}) {
      const qt = [...new Set(terms(task))].filter((t) => !REQUEST_WORDS.has(t) && !t.split("_").every((w) => REQUEST_WORDS.has(w)));
      const scored = [...skills.values()].map((s) => {
        const neg = new Set(terms((s.description.split(/Không dùng/i)[1] ?? "")));
        const pos = qt.filter((t) => s.terms.has(t) && !neg.has(t)).length, negHits = qt.filter((t) => neg.has(t)).length;
        return { name: s.name, score: +((pos - 0.5 * negHits) / Math.max(qt.length, 1)).toFixed(3) };
      }).sort((a, b) => b.score - a.score);
      const best = scored[0];
      const pick = best && best.score >= threshold ? best.name : null;
      emit(pick ? "skill_selected" : "skill_not_selected", { level: 1, task: task.slice(0, 120), scores: scored, threshold, picked: pick });
      return pick;
    },

    // ---- level 2: activation ------------------------------------------------------------------
    load(name) {
      const s = skills.get(name);
      if (!s) { emit("skill_error", { level: 2, skill: name, error: "unknown skill", known: [...skills.keys()] }); return { ok: false, error: `Không có skill "${name}". Skill có: ${[...skills.keys()].join(", ")}.` }; }
      const { body } = parse(readFileSync(path.join(s.dir, "SKILL.md"), "utf8"));
      const links = [...body.matchAll(/\]\(((?:references|scripts|assets)\/[^)]+)\)|`(?:node\s+)?\.claude\/skills\/[^/]+\/((?:references|scripts)\/[^`\s]+)/g)].map((m) => m[1] ?? m[2]);
      loaded.add(name);
      emit("skill_loaded", { level: 2, skill: name, chars: body.length, tokens: estTokens(body), resources_listed: [...new Set(links)], resources_loaded: 0 });
      return { ok: true, name, instructions: body, resources: [...new Set(links)] };
    },

    // ---- level 3: one resource on demand --------------------------------------------------------
    readFile(name, rel) {
      const s = skills.get(name);
      if (!s) { emit("skill_error", { level: 3, skill: name, file: rel, error: "unknown skill" }); return { ok: false, error: "unknown skill" }; }
      if (!loaded.has(name)) { emit("skill_error", { level: 3, skill: name, file: rel, error: "skill not activated (load_skill first)" }); return { ok: false, error: "Gọi load_skill trước." }; }
      const full = path.resolve(s.dir, rel);
      if (!full.startsWith(s.dir + path.sep)) { emit("skill_error", { level: 3, skill: name, file: rel, error: "path escapes the skill folder", action: "denied by harness" }); return { ok: false, error: "Chỉ đọc file trong thư mục skill." }; }
      if (!existsSync(full)) { emit("skill_error", { level: 3, skill: name, file: rel, error: "file not found" }); return { ok: false, error: `Không có ${rel}.` }; }
      const text = readFileSync(full, "utf8");
      emit("skill_resource", { level: 3, skill: name, file: rel, chars: text.length, tokens: estTokens(text) });
      return { ok: true, file: rel, text };
    },
    runScript(name, rel) {
      if (!allowScripts) { emit("skill_error", { level: 3, skill: name, file: rel, error: "harness gives no shell tool: scripts cannot run", action: "denied by harness permissions" }); return { ok: false, error: "Harness này không cho chạy script; đọc file hoặc nhờ người chạy." }; }
      return { ok: false, error: "not implemented" };
    },
  };
}

/** OpenAI-style tool definitions the agent loop can expose. */
export const SKILL_TOOLS = [
  { type: "function", function: { name: "load_skill", description: "Nạp hướng dẫn (SKILL.md) của một skill trong <available_skills> khi việc khớp mô tả.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false } } },
  { type: "function", function: { name: "read_skill_file", description: "Đọc một file tham chiếu của skill đã nạp (references/...), chỉ khi bước đang làm cần.", parameters: { type: "object", properties: { name: { type: "string" }, file: { type: "string" } }, required: ["name", "file"], additionalProperties: false } } },
];
