// S04 — trigger eval: does the description make the model pick claims-triage when it should, and only then?
// Simulates tier-1 skill selection: the model sees only names + descriptions (as a harness exposes them).
// Usage: node evals/s04-trigger/run.mjs [--trials 3]
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { readJsonl } from "../../src/lib/data.mjs";
import { p } from "../../src/lib/paths.mjs";
import { MODEL } from "../../src/lib/llm.mjs";
import { needsCredentials, writeReport, mapLimit, pct } from "../lib/common.mjs";

needsCredentials();
const here = path.dirname(fileURLToPath(import.meta.url));
const trials = Number(process.argv[process.argv.indexOf("--trials") + 1]) || 1;
const skillMd = readFileSync(p(".claude/skills/claims-triage/SKILL.md"), "utf8");
const desc = skillMd.match(/^description:\s*(.*)$/m)[1];
const skills = [{ name: "claims-triage", description: desc }, ...JSON.parse(readFileSync(path.join(here, "distractors.json"), "utf8"))];
const names = [...skills.map((s) => s.name), "none"];
const system = `You are an assistant inside a claims team's repository. Before answering, decide which one skill (if any) to load for the user's request. Load a skill only when its description fits the request.\n\n<available_skills>\n${skills.map((s) => `<skill name="${s.name}">${s.description}</skill>`).join("\n")}\n</available_skills>`;
const client = new Anthropic();
const cases = readJsonl(path.join(here, "prompts.jsonl"));
const jobs = cases.flatMap((c) => Array.from({ length: trials }, (_, t) => ({ ...c, t })));

const rows = await mapLimit(jobs, 4, async (c) => {
  const res = await client.messages.create({
    model: MODEL, max_tokens: 2000, system,
    messages: [{ role: "user", content: c.prompt }],
    output_config: { effort: "low", format: { type: "json_schema", schema: { type: "object", properties: { skill: { type: "string", enum: names } }, required: ["skill"], additionalProperties: false } } },
  });
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  const skill = res.stop_reason === "end_turn" ? JSON.parse(text).skill : `error:${res.stop_reason}`;
  return { id: c.id, t: c.t, should: c.should, picked: skill, fired: skill === "claims-triage" };
});

const tp = rows.filter((r) => r.should && r.fired).length;
const fp = rows.filter((r) => !r.should && r.fired).length;
const fn = rows.filter((r) => r.should && !r.fired).length;
const md = [
  `# S04 trigger eval — ${cases.length} labelled prompts × ${trials} trial(s), model ${MODEL}`, "",
  `- precision: ${pct(tp, tp + fp)}  (fired correctly / all fires)`,
  `- recall: ${pct(tp, tp + fn)}  (fired / should fire)`,
  `- team threshold: precision ≥ 90%, recall ≥ 90%`, "",
  "Misses:", ...rows.filter((r) => r.should !== r.fired).map((r) => `- ${r.id} (trial ${r.t}): should=${r.should}, picked=${r.picked}`),
].join("\n");
writeReport(here, "s04", rows, md);
