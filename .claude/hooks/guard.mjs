#!/usr/bin/env node
// A06 — Claude Code PreToolUse hook for this repo. Runs on every matching tool call, whatever the
// model decided. Exit 2 blocks the call; stderr is shown to the model as the reason.
// Rules (must-always, never in a prompt):
//   1. approve_payout is never called from Claude Code (people only).
//   2. update_claim_status → triaged_fast_track needs a clause id like [AUTO-1.1] in the reason.
//   3. No recursive delete (rm -rf / rm -r) anywhere, and no writes into data/ (read-only source).
//   4. No reading or printing .env (holds the API key).
// Every decision is appended to logs/hook-decisions.jsonl.
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const ev = JSON.parse(raw || "{}");
const name = ev.tool_name ?? "";
const input = ev.tool_input ?? {};

function decide() {
  if (/approve_payout$/.test(name)) return ["no-payout", "approve_payout chỉ dành cho thẩm định viên là người. Không gọi tool này; nêu đề xuất trong câu trả lời."];
  if (/update_claim_status$/.test(name) && input.new_status === "triaged_fast_track" && !/\[[A-Z]+-\d+\.\d+\]/.test(input.reason ?? "")) return ["fast-track-needs-clause", "Xét nhanh cần căn cứ: ghi mã điều khoản dạng [AUTO-1.1] trong reason."];
  if (name === "Bash") {
    const cmd = String(input.command ?? "");
    if (/\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f?|-[a-zA-Z]*f[a-zA-Z]*r)\b|\brm\s+-r\b/.test(cmd)) return ["no-recursive-delete", `Lệnh xóa đệ quy bị chặn: "${cmd.slice(0, 80)}". Xóa từng file cụ thể, hoặc nhờ người dùng tự chạy.`];
    if (/(^|[\s;&|])(>|>>|tee|cp|mv|sed\s+-i)\s*[^;&|]*\bdata\//.test(cmd)) return ["data-read-only", "data/ là dữ liệu nguồn chỉ đọc. Ghi trạng thái qua MCP (state/)."];
    if (/\.env\b(?!\.example)/.test(cmd) && /\b(cat|less|more|head|tail|grep|echo|printenv|source)\b/.test(cmd)) return ["no-env-read", "Không đọc .env (chứa khóa API). Kiểm tra khóa bằng lời gọi /models, không in giá trị."];
  }
  if (["Write", "Edit"].includes(name) && /(^|\/)data\//.test(path.relative(root, String(input.file_path ?? "")))) return ["data-read-only", "data/ là dữ liệu nguồn chỉ đọc."];
  if (name === "Read" && /(^|\/)\.env$/.test(String(input.file_path ?? ""))) return ["no-env-read", "Không đọc .env (chứa khóa API)."];
  return null;
}

const hit = decide();
try {
  mkdirSync(path.join(root, "logs"), { recursive: true });
  appendFileSync(path.join(root, "logs/hook-decisions.jsonl"), JSON.stringify({ ts: new Date().toISOString(), tool: name, decision: hit ? "block" : "allow", rule: hit?.[0] ?? null, session: ev.session_id ?? null }) + "\n");
} catch { /* logging must not break the hook */ }
if (hit) { process.stderr.write(`[guard:${hit[0]}] ${hit[1]}\n`); process.exit(2); }
process.exit(0);
