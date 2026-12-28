# AG08 — bộ nhớ dài hạn

Code: [src/agent/runtime/memory.mjs](../../src/agent/runtime/memory.mjs). Agent dùng qua 2 tool `memory_view` và `memory_upsert`. Bộ nhớ không được nạp sẵn vào prompt.

| yêu cầu | cách làm |
|---|---|
| qua tool | `memory_view(query)`, `memory_upsert(key, value)` |
| theo user/tenant | một file cho mỗi tenant (`memory/<tenant>.json`). Tenant do **host** đặt từ cấu hình (`team-claims-hn`), model không chọn được. Tên tenant được kiểm `^[a-z0-9-]{3,40}$` để chặn đường dẫn kiểu `../` |
| cập nhật, không nối thêm | key kebab-case; cùng key → ghi đè giá trị, `version + 1`, giữ `created_at`, đổi `updated_at` |
| có nguồn và ngày | `source` = run id + mã hồ sơ, do host gắn; `created_at`, `updated_at` |
| không lưu thông tin xác thực | từ chối nội dung giống khóa `sk-…`, `bearer …`, `password=`/`mật khẩu:`/`token=`, CCCD 12 số, số thẻ, UUID dạng khóa |

Bộ nhớ thật mà agent tự ghi khi chạy: [team-claims-hn.snapshot.json](team-claims-hn.snapshot.json). Gồm 3 bài học, ví dụ "hồ sơ sức khỏe nội trú cần invoice + itemized_bill…", mỗi mục có nguồn là run id. Trong các lần chạy thật, agent gọi `memory_view` 30 lần và `memory_upsert` 5 lần.

Test offline: "memory: tenant-scoped, update not append, source and date, credentials refused".
