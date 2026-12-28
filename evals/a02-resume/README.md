# A02 / A05 / AG09 — kế hoạch và trạng thái lưu ra file, chạy tiếp từ checkpoint

| file trong `runs/<run_id>/` | ghi khi nào | nội dung |
|---|---|---|
| `state.json` | sau **mỗi lượt** (ghi file tạm rồi rename, không bao giờ dở dang) | kế hoạch, tin nhắn, facts, điều khoản đã kiểm, side effect, token, chi phí, thời gian, lý do dừng |
| `PLAN.md` | cùng lúc | kế hoạch dạng đọc được: bước nào xong `[x]`, thất bại `[!]`, đã ghi gì với key nào |
| `write-ahead.json` | **trước** mỗi lần ghi tới server | nguyên văn tham số lần ghi theo idempotency key |
| `trace.jsonl` | mỗi sự kiện | xem A08 |

**Idempotency key = run id + bước hành động**, do host đặt, model không tự đặt: `run-…:CLM-002:status:sent_to_adjuster`, `run-…:CLM-021:request_documents`. Cùng hành động thì cùng key. Đổi quyết định (trạng thái khác) thì key khác.

**Chạy tiếp không lặp side effect**, có ba lớp:
1. `write-ahead.json`: lần chạy tiếp lặp lại hành động có key đã lưu → host gửi **đúng tham số lần đầu** (kể cả khi model viết lý do khác) → server trả lại kết quả cũ.
2. Sổ idempotency của server (`state/idempotency.json`): cùng key + cùng tham số → trả kết quả cũ (`replayed: true`), không ghi lần hai.
3. `side_effects` trong checkpoint: lần ghi đã biết thì host không gọi lại server.

## Log thật: [RESUME-LOG.md](RESUME-LOG.md)

CLM-002: lần 1 bị giết (`exit 137`) **ngay sau** khi lệnh `update_claim_status` tới server, trước khi lưu checkpoint của lượt đó. Lần 2 là một process mới, chỉ đọc `state.json`. Model gọi lại lệnh ghi, host dùng lại tham số đã lưu, và server trả `replayed`. Lịch sử của CLM-002 chỉ có **1** dòng.

Phiên bản đầu chưa có write-ahead. Lần chạy tiếp viết lý do khác nên server từ chối (cùng key, tham số khác); agent lặp 3 lượt rồi dừng `no_progress`. Lỗi này là lý do thêm write-ahead (ghi ở [A08](../a08-observability/TAXONOMY.md)).

Chế độ plan → execute cũng là một lần chạy tiếp trên cùng checkpoint ([A04](../a04-runtime/PLAN-EXECUTE-LOG.md)).

Test offline: "crash after a write, resume from the checkpoint in a fresh run: no second side effect" (lý do viết khác vẫn được trả lại kết quả cũ, lịch sử 1 dòng, giữ cách viết đầu).
