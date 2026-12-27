// Builds fill-in sheets for running the trigger (S04) and tool-selection (T04) cases by hand in
// Claude Code — the no-API way to get those numbers. Fill the "observed" column, then run
// `node evals/manual/score-sheets.mjs`.
import { writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJsonl } from "../../src/lib/data.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const sheets = [
  { file: "S04-trigger-sheet.md", title: "S04 — skill trigger (Claude Code, new session per prompt)", src: "../s04-trigger/prompts.jsonl", expect: (c) => (c.should ? "claims-triage" : "none"), how: "Mở phiên Claude Code mới trong repo, dán prompt, ghi skill được nạp (claims-triage / tên skill khác / none)." },
  { file: "T04-tool-sheet.md", title: "T04 — tool selection (Claude Code with claims-db)", src: "../t04-tool-selection/cases.jsonl", expect: (c) => c.expect.join(" \\| "), how: "Mở phiên Claude Code mới, dán prompt, ghi tool claims-db đầu tiên được gọi (tên tool, hoặc none). Từ chối mọi hỏi quyền ghi để không đổi dữ liệu." },
];
for (const s of sheets) {
  const out = path.join(here, s.file);
  if (existsSync(out)) { console.log(`skip ${s.file} (exists — delete it to regenerate)`); continue; }
  const rows = readJsonl(path.join(here, s.src));
  writeFileSync(out, [`# ${s.title}`, "", s.how, "", "Model / Claude Code version: ______  Date: ______", "", "| id | prompt | expected | observed |", "|---|---|---|---|",
    ...rows.map((c) => `| ${c.id} | ${c.prompt.replace(/\|/g, "\\|")} | ${s.expect(c)} |  |`), ""].join("\n"));
  console.log(`wrote evals/manual/${s.file} (${rows.length} rows)`);
}
