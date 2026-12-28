# M01 — 3 phiên agent song song, ngữ cảnh tách biệt

Bài: viết test, viết tài liệu và review an toàn **cùng lúc** cho phần multi-agent (G5), mỗi việc một phiên agent riêng, mỗi phiên một git worktree + branch riêng, không phiên nào được sửa file của phiên khác. Sau đó gộp, chạy bộ test chung, và sửa những gì các phiên tìm ra.

## Cách tách

Cả ba branch tách từ cùng một commit lõi [`2d09545`](https://github.com/pmduy/claims-agent/commit/2d09545). Mỗi phiên chạy trong worktree của nó (`claims-agent-wt/<tên>`), ngữ cảnh mới (không thấy hội thoại của phiên chính), nhận một bản giao việc có: mục tiêu, thư mục duy nhất được làm, **đúng một file được tạo**, ngoài phạm vi (không sửa `src/`, không gọi LLM, không push, không đổi branch), tài liệu cần đọc, cách kiểm, ngân sách lượt tool, điều kiện dừng và mẫu báo cáo.

| Phiên | Branch | File sở hữu | Commit | Kết quả |
|---|---|---|---|---|
| A — test ca biên | [`m01/tests`](https://github.com/pmduy/claims-agent/tree/m01/tests) | `test/multi-edge.test.mjs` | `7b8da93` | 10 test, 10 pass; báo 2 lỗi kiểm bằng chứng (A1, A2) và 2 điểm nhẹ |
| B — runbook vận hành | [`m01/docs`](https://github.com/pmduy/claims-agent/tree/m01/docs) | `docs/MULTI-RUNBOOK.md` | `87125b0` | Runbook 144 dòng; báo 4 điểm code (B1–B4) |
| C — review input không tin cậy | [`m01/review`](https://github.com/pmduy/claims-agent/tree/m01/review) | `evals/m01-sessions/REVIEW-untrusted-input.md` | `e68e9c7` | 3 mức cao, 4 trung bình, 1 thấp; mỗi cái có kịch bản tái hiện |

Ba phiên chạy song song: A xong sau 42 giây, B sau 58 giây, C sau 109 giây (thời gian tường của phiên nền).

## Kiểm đụng file trước khi gộp

`node evals/m01-sessions/check.mjs 2d09545` — so `git diff --name-only` của từng branch với bảng sở hữu, rồi tìm file xuất hiện ở hai branch:

```
m01/tests: 1 commit(s), files ["test/multi-edge.test.mjs"]  ✓ only owned files
m01/docs: 1 commit(s), files ["docs/MULTI-RUNBOOK.md"]  ✓ only owned files
m01/review: 1 commit(s), files ["evals/m01-sessions/REVIEW-untrusted-input.md"]  ✓ only owned files
✓ no file touched by two sessions
```

Gộp bằng `git merge --no-ff` từng branch vào `main` (merge commit `ef7fe0f`, `4c6166a`, `5a860d6`), không xung đột. Bộ test chung sau khi gộp: **18 pass / 0 fail** cho phần multi, cả repo pass.

## Sau khi gộp: phiên chính kiểm lại rồi sửa

Báo cáo của phiên con là lời của agent khác — không tin ngay. Mỗi phát hiện mức cao và trung bình được kiểm lại bằng một test hồi quy (`test/multi.test.mjs`, nhóm "fix …"); tất cả đều tái hiện được trên code cũ, và được sửa trong [`e968b16`](https://github.com/pmduy/claims-agent/commit/e968b16):

| Mã | Phát hiện (phiên) | Mức | Sửa |
|---|---|---|---|
| A1/A2, F4 | Quote toàn dấu cách qua được kiểm bằng chứng (A, C) | Trung bình | Đo độ dài sau chuẩn hóa; quote ≥ 8 ký tự có nội dung; `date_quote` phải chứa đúng ngày |
| F1 | Thiếu số tiền/ngày vẫn xét nhanh (C) | Cao | Xét nhanh cần số tiền > 0 và ngày đã biết; code tự quét mọi số tiền trong mô tả, ≥ 50 triệu thì sang người |
| F2 | Mâu thuẫn `injury_reported` bị nuốt (C) | Cao | An toàn trước: `yes` thắng, host tính lại giấy tờ, ghi conflict |
| F3 | Chạy lại ghi đè hồ sơ người đã `approved` (C) | Cao | Server từ chối ở role `triage_agent` |
| F5 | Không kiểm schema report (C) | Trung bình | zod `.strict()` trước khi kiểm bằng chứng |
| F6 | `covered` mà dẫn điều khoản loại trừ vẫn xét nhanh (C) | Trung bình | Mâu thuẫn ngữ nghĩa → `adjuster_review` |
| B1 | Gọi lại `check_documents` lỗi bị coi là đủ (B) | Cao | `recheck_failed` → người xem |
| B2 | `type` của conflict đè `type` sự kiện (B) | Thấp | Đổi tên `conflict_type` |
| B3 | Ngân sách token cả lần chạy không cưỡng chế khi thử lại (B) | Trung bình | Lần thử lại chỉ dùng phần còn lại; `retry_skipped` |
| B4 | Log nói `adjuster_review` nhưng tuyến khác (B) | Trung bình | Mọi decision có `effect: adjuster_review` buộc tuyến |
| F8 | Worker đọc được `reason` tự do của lần chạy trước (C) | Thấp | Bỏ `reason` khỏi `history` trong context worker |
| A3 | Regex chữ worker không chuẩn hóa Unicode (A) | Thấp | `normalize("NFC")` trước khi so (chưa có test riêng) |
| F7 | Regex injection hẹp (C) | Trung bình | **Chưa sửa** — regex chỉ là một lớp; an toàn dựa vào các điều kiện code F1/F2/F6 |

Sau khi sửa: toàn repo `npm test` **118 pass / 0 fail**.

## Bài học

- Tách theo **file sở hữu** chứ không theo "chủ đề": luật "đúng một file" làm việc gộp thành cơ học và kiểm được bằng script.
- Phiên review và phiên test, chạy trên ngữ cảnh mới, tìm ra lỗi mà phiên chính (người viết code) không thấy: 3 lỗi mức cao.
- Lời phiên con được coi là input không tin cậy: chỉ sửa sau khi có test tái hiện. Hai phiên tự ghi dòng attribution khác bản giao việc (`Sonnet 5.6` — model thật chạy phiên) — vẫn để nguyên vì đó là sự thật.
