// H02 demo: the home-made harness finds, selects and loads skills, level by level, and traces
// every failure. Offline (selection by description overlap; with a model, the model calls load_skill).
import { writeFileSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { p } from "../../src/lib/paths.mjs";
import { createTracer } from "../../src/agent/runtime/trace.mjs";
import { createSkillLoader } from "../../src/agent/runtime/skills.mjs";

const runDir = p("evals/h02-skills/runs/demo");
rmSync(runDir, { recursive: true, force: true });
const tracer = createTracer({ runDir, runId: "h02-demo", traceId: "h02demo0001" });
const shown = [];
const emit = (type, data) => { const e = tracer.emit(type, data); shown.push(e); };

const loader = createSkillLoader({ dirs: [p(".claude/skills"), p("evals/h02-skills/fixtures/skills")], emit, allowScripts: false });

const scenarios = [
  { task: "Xử lý giúp tôi hồ sơ CLM-002, xe bị ngập nước có được bồi thường không?", then: (s) => { loader.load(s); loader.readFile(s, "references/extraction-guide.md"); loader.runScript(s, "scripts/get_claim.mjs"); } },
  { task: "Thẩm định viên được duyệt chi tối đa bao nhiêu, quy định thế nào?", then: (s) => { loader.load(s); loader.readFile(s, "references/citation-rules.md"); loader.readFile(s, "../../../.env"); } },
  { task: "Viết giúp tôi một bài thơ về mùa xuân", then: () => {} },
];
for (const sc of scenarios) { emit("task", { task: sc.task }); const s = loader.select(sc.task); if (s) sc.then(s); }
emit("task", { task: "(thử) nạp skill không tồn tại" });
loader.load("approve-payout");

const trace = readFileSync(tracer.file, "utf8").trim().split("\n");
const fmt = (e) => {
  const { trace_id, run_id, ts, type, ...d } = e;
  return `| ${type} | ${d.level ?? "—"} | ${d.skill ?? d.picked ?? (d.found ? d.found.join(", ") : "") ?? ""} | ${JSON.stringify(d).replace(/\|/g, "/").slice(0, 170)} |`;
};
const md = `# H02: log nạp skill trong harness tự viết

\`\`\`bash
node evals/h02-skills/run.mjs
\`\`\`

Thư mục quét: \`.claude/skills\` (2 skill thật: \`claims-triage\`, \`kb-lookup\`) và \`evals/h02-skills/fixtures/skills\` (3 skill cố ý viết sai để thử lỗi). Trace JSONL: \`evals/h02-skills/runs/demo/trace.jsonl\` (${trace.length} sự kiện, trace id \`h02demo0001\`).

| sự kiện | cấp | skill | chi tiết |
|---|---|---|---|
${shown.map(fmt).join("\n")}

## Đọc log

- **Cấp 1 (metadata)**: \`skill_index\` chỉ đưa tên và mô tả của 2 skill hợp lệ vào context (~${shown.find((e) => e.type === "skill_index").tokens} token). 3 skill lỗi bị bỏ qua, mỗi skill có một dòng \`skill_error\` nói rõ vì sao (tên không kebab-case, thiếu frontmatter, tên không khớp thư mục và mô tả chứa thẻ XML).
- **Chọn**: \`skill_selected\` ghi điểm của từng skill và ngưỡng. Câu hỏi về hồ sơ CLM-002 chọn \`claims-triage\`; câu hỏi quy định chọn \`kb-lookup\`; câu "bài thơ" không khớp skill nào (\`skill_not_selected\`), nên không nạp gì.
- **Cấp 2 (SKILL.md)**: \`skill_loaded\` chỉ xảy ra sau khi chọn; ghi số token của phần thân và danh sách file tham chiếu **chưa nạp** (\`resources_loaded: 0\`).
- **Cấp 3 (tài nguyên)**: \`skill_resource\` nạp đúng một file khi bước cần đến.
- **Skill không vượt quyền harness**: \`scripts/get_claim.mjs\` không chạy được vì harness này không có tool shell (\`denied by harness permissions\`). Đọc \`../../../.env\` bị chặn vì ra ngoài thư mục skill, và harness kiểm tra đường dẫn trước khi mở file.
- **Skill lỗi truy được trong log**: mọi lỗi là sự kiện \`skill_error\` có cấp, tên skill và lý do; \`load_skill("approve-payout")\` trả về danh sách skill có thật.
`;
writeFileSync(p("evals/h02-skills/SKILL-LOG.md"), md);
console.log(shown.map((e) => `${e.type.padEnd(19)} ${JSON.stringify({ ...e, trace_id: undefined, run_id: undefined, ts: undefined }).slice(0, 150)}`).join("\n"));
