# Runbook vận hành (Tuần 4 · W03, W04)

Giải pháp đã ship: **Claims agent**, web app hỗ trợ thẩm định viên.

- Phân loại hồ sơ: offline hoặc DeepSeek.
- Hỏi đáp nhiều hồ sơ (orchestrator).
- Nộp hồ sơ.
- Tra cứu sổ tay có trích nguồn (RAG).

Dữ liệu giả lập.

| | |
|---|---|
| Production | https://claims-agent-drab.vercel.app (Vercel project `claims-agent`) |
| Mã nguồn | github.com/pmduy/claims-agent, nhánh `main` |
| Owner | pmduy (Phạm Minh Duy); người review: mentor Nam Nguyen |
| Manifest phát hành | `config/release.json`: model đã ghim, SLO, chế độ mặc định, ghi chú dữ liệu |
| Stack | Node 20, Vercel Functions (`api/index.mjs` → `src/web/app.mjs`), DeepSeek API (tuỳ chọn) |

## 1. Yêu cầu phi chức năng và SLO

| Chỉ số | Mục tiêu | Đo ở đâu |
|---|---|---|
| Độ trễ phân loại offline p95 | ≤ 500 ms | `/api/metrics` → `latency_ms./api/triage` |
| Độ trễ phân loại online p95 | ≤ 90 s (bước coverage dùng deepseek-v4-pro) | log `requests.jsonl` / log stream của Vercel |
| Độ trễ tra cứu offline p95 | ≤ 300 ms | `/api/metrics` |
| Chi phí mỗi hồ sơ online | ≤ $0.02 | `cost_usd` trong log; eval W02: $0.0024–0.0073 |
| Xét nhanh sai | 0 | eval W01/W02 trước mỗi lần phát hành |
| Sẵn sàng | 99% request có trả lời (trả lời bằng chế độ offline vẫn tính) | log stream: tỉ lệ 5xx |
| Dữ liệu | Chỉ dữ liệu giả lập. DeepSeek đặt máy chủ ngoài Việt Nam: chưa được gửi dữ liệu khách hàng thật khi chưa có thoả thuận xử lý dữ liệu và chưa review nơi lưu trữ (HD-10) | review bảo mật |

## 2. Giám sát

- **Mỗi request API**: một dòng JSON trên stdout (Vercel giữ trong log stream) và trong `logs/requests.jsonl`. Gồm `trace_id` (trả về trong header `x-trace-id` và trong body), đường dẫn, mã trạng thái, ms, chế độ, route, `usd`, model quan sát được và cờ `model_drift`.
- **Agent và workflow**: trace JSONL theo lần chạy (`runs/<run_id>/trace.jsonl`, `runs/workflow/<trace_id>.jsonl`).
- `GET /api/health`: phiên bản (commit), kill switch, model đã ghim, có khoá hay không, số đoạn trong index, SLO. Trả 503 khi bảo trì.
- `GET /api/metrics`: số request, tỉ lệ lỗi, p50/p95 theo đường dẫn, số lần gọi model, chi phí cộng dồn, số lần lệch model. Lưu ý: số đếm theo instance (serverless không chia sẻ bộ nhớ); lịch sử đầy đủ nằm ở log stream.
- **Báo động khi**:
  - 5xx > 1% trong 15 phút;
  - p95 online > 90 s;
  - chi phí ngày > $1;
  - có `model_drift: true`;
  - có 👎 với ghi chú "sai quyết định".
- **Kênh phản hồi của người dùng**: nút 👍/👎 kèm góp ý dưới mỗi kết quả (phân loại, hỏi đáp, tra cứu) → `POST /api/feedback`, ghi vào `logs/feedback.jsonl` và log stream, kèm `trace_id` để mở lại đúng lần chạy. Mỗi tuần owner đọc phản hồi; ca 👎 được thêm vào bộ eval.

## 3. Kill switch

Biến môi trường `CLAIMS_KILL_SWITCH`:

| Giá trị | Tác dụng |
|---|---|
| `off` (mặc định) | Bình thường |
| `offline` | Không gọi model: phân loại và tra cứu chuyển sang offline (có thông báo `forced_offline`), hỏi đáp orchestrator trả 503. Dùng khi DeepSeek lỗi, chi phí tăng bất thường, hoặc model trả lời sai |
| `maintenance` | Mọi API hành động trả 503, `/api/health` trả 503. Dùng khi có sự cố dữ liệu hoặc bảo mật |
| giá trị lạ | Coi như `maintenance` (fail closed) |

```bash
vercel env add CLAIMS_KILL_SWITCH production   # nhập: offline (hoặc maintenance)
vercel deploy --prod                           # biến môi trường mới có hiệu lực sau khi deploy
# Nhanh hơn khi đang có sự cố: rollback (mục 4), hoặc xoá DEEPSEEK_API_KEY → mọi chế độ online báo thiếu khoá
```

Đã thử ở máy local: `offline` → yêu cầu online được trả về bằng provider offline kèm thông báo; `maintenance` → health 503, triage 503.

## 4. Rollback

Mỗi lần deploy là một bản bất biến trên Vercel. Quay lại bản trước:

```bash
vercel ls claims-agent                    # liệt kê các deployment
vercel rollback                           # production về bản trước đó
vercel rollback <deployment-url>          # hoặc về một bản cụ thể
vercel promote <deployment-url>           # đưa một bản preview đã kiểm lên production
```

Trước khi đưa lên production, chạy theo thứ tự:

1. `npm test`
2. `npm run eval:w01 && npm run eval:w02 && npm run eval:r02` (offline, 0 đ): không có ca xét nhanh sai, R02 bám nguồn = 1.0
3. `vercel deploy` (bản preview), rồi mở `/api/health` và thử `/kb` với một câu
4. `vercel promote <preview-url>`

Ghim model: `config/release.json` cùng biến môi trường `DEEPSEEK_MODEL_FAST` / `DEEPSEEK_MODEL_PRO`. Đổi model nghĩa là một lần phát hành mới (chạy lại eval, rồi deploy); không đổi ngầm.

## 5. Bí mật

- `DEEPSEEK_API_KEY` chỉ nằm trong `.env` ở máy local (gitignore và `.vercelignore` đều bỏ qua file này) và trong biến môi trường Vercel. Không bao giờ nằm trong mã hay log.
- Trước mỗi commit: quét diff tìm `sk-` và khoá cũ.
- Khoá cũ đã lộ trong chat cần được xoay vòng (bạn đã được nhắc).
- Một khoá cũ không còn hiệu lực vẫn nằm trong lịch sử git (commit 95f5fe0). Chưa quyết định có viết lại lịch sử hay không.
- Trước khi đặt `DEEPSEEK_API_KEY` lên Vercel nên thêm mã truy cập, vì URL đang công khai: ai có URL cũng tiêu tiền của bạn.

## 6. Review bảo mật (danh sách kiểm)

- [x] Không có tool chi tiền cho agent: `approve_payout` bị chặn ở 3 lớp
- [x] Lời khai là dữ liệu: câu chỉ dẫn bị chặn ở bước screen, đưa sang thẩm định viên
- [x] Lệnh ghi cần người duyệt (`request_documents`), khoá idempotency do host đặt
- [x] Đầu vào web được kiểm (độ dài, ngày, hợp đồng, giấy tờ); hồ sơ mới chỉ ghi vào file mẫu (`/tmp` trên Vercel)
- [x] `.env` không được deploy (`/.env` trả 404, đã kiểm)
- [ ] Chưa có xác thực người dùng trên URL công khai → thêm trước khi có khoá hoặc dữ liệu thật
- [ ] Chưa có giới hạn tốc độ (rate limit): nên bật Vercel Firewall rate limit cho `/api/*`

## 7. Khi có sự cố

1. Mở `/api/health` và `/api/metrics`. Lọc log stream theo `trace_id` của ca bị báo lỗi.
2. Kết quả sai hoặc có nguy cơ: `CLAIMS_KILL_SWITCH=offline`, hoặc rollback.
3. Thêm ca đó vào bộ eval (W01/W02/R02). Sửa, chạy lại eval, deploy bản preview, rồi promote.
4. Ghi lại diễn biến vào `docs/DECISIONS.md`.
