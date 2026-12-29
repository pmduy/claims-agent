# W03/W04: kiểm tra sau khi deploy (29/12/2026)

Push `ff5eb63` lên `main` → tích hợp GitHub của Vercel tự deploy **production** (`claims-agent-2ersbr7pl-pmduys-pet.vercel.app`, alias https://claims-agent-drab.vercel.app). Bản production trước đó vẫn còn trên Vercel, nên `vercel rollback` quay về được ngay.

| Kiểm tra | Kết quả |
|---|---|
| `GET /api/health` | 200 · `version: "ff5eb63"`, `kill_switch: "off"`, model đã ghim, SLO |
| `/`, `/kb`, `/submit` | 200 |
| `/.env` | 404 (không được deploy) |
| `/api/triage?id=CLM-102&mode=offline` | `adjuster_review` (hợp đồng hết hạn), 6 ms |
| `/api/kb?q=Dấu hiệu thủy kích là gì?` | trích `HD-03:nhan-dien-thuy-kich`, `grounded: true`, header `x-trace-id` |
| `POST /api/feedback` | lưu được, có `trace_id` |
| `/api/metrics` | 200 (số đếm theo instance) |

Log trên Vercel (`vercel logs <deployment>`) có các dòng JSON có cấu trúc:

```json
{"kind":"request","trace_id":"6ceeba52181b3c84","path":"/api/triage","mode":"offline","claim_id":"CLM-102","route":"adjuster_review","degraded":false,"status":200,"ms":6}
{"kind":"request","trace_id":"548e951fa2e89d76","path":"/api/kb","mode":"offline","found":true,"grounded":true,"usd":0,"status":200,"ms":14}
{"kind":"feedback","trace_id":"56697cbbca032df6","target":"deploy-check","about":"smoke test","rating":"up","comment":"kiểm tra sau deploy"}
```

Kill switch đã thử ở máy local (`offline` → yêu cầu online trả bằng offline kèm thông báo; `maintenance` → health 503, triage 503). Trên Vercel chưa diễn tập (cần đặt biến môi trường rồi deploy lại).

Chưa làm:

- Chưa diễn tập rollback trên production.
- Chưa có `DEEPSEEK_API_KEY` trên Vercel (chế độ online báo thiếu khoá).
- Chưa có xác thực người dùng.
