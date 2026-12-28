# A07 — agent con

Mô tả, số liệu và một lần giao việc đầy đủ: [SUBAGENT-LOG.md](SUBAGENT-LOG.md) (`node evals/a07-subagent/report.mjs`).

Tóm tắt: `research_policy` có ngữ cảnh riêng, 2 tool, output có schema. **Host kiểm output bằng code** trước khi trả về: điều khoản có thật, quote nguyên văn. Agent chính gọi song song khi có 2 câu hỏi độc lập (37 lượt như vậy trong các lần chạy thật). Mỗi lần giao việc, agent con dùng khoảng 7,6k token bên trong nhưng chỉ trả về khoảng 1,4k ký tự cho agent chính.
