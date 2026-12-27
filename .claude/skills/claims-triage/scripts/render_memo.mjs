#!/usr/bin/env node
// Renders a checked triage file into out/memos/<CLAIM_ID>.md with a fixed template.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { p } from "../../../../src/lib/paths.mjs";

const doc = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (!doc.route) {
  console.error("Run check_triage.mjs first: the file has no route.");
  process.exit(1);
}
const e = doc.extraction ?? {};
const c = doc.coverage;
const vnd = (n) => `${Number(n).toLocaleString("vi-VN")} đ`;
const memo = `# Memo sơ bộ — ${doc.claim_id}

**Tuyến xử lý:** \`${doc.route}\` — ${doc.reasons.join("; ")}
**Quyết định sơ bộ:** ${c ? c.decision : "chưa đánh giá"} _(không phải quyết định chi trả)_

## Sự việc
- Loại: ${e.incident_type ?? "?"} · Ngày: ${e.incident_date ?? "?"} · Nơi: ${e.incident_location ?? "?"}
- Số tiền đề nghị: ${e.amount_stated ? vnd(e.amount_claimed_vnd) : "không nêu"}
- Cờ: ${[...(e.red_flags ?? []).map((f) => f.code), ...doc.checks.derived_flags.map((f) => `${f.code}*`)].join(", ") || "không có"}  _(* do code tính)_

## Điều khoản
${c ? c.relevant_quotes.map((q) => `- [${q.clause_id}] "${q.quote}"`).join("\n") : "- (không có)"}

${c ? c.summary : ""}

## Việc cần làm
- Giấy tờ còn thiếu: ${doc.missing_documents.join(", ") || "không"}
${(c?.open_questions ?? []).map((q) => `- ${q}`).join("\n")}
${doc.checks.rule_violations.map((v) => `- Kiểm tra: ${v.code} — ${v.detail}`).join("\n")}
`;
mkdirSync(p("out/memos"), { recursive: true });
const file = p("out/memos", `${doc.claim_id}.md`);
writeFileSync(file, memo);
console.log(file);
