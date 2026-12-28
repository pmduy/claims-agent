// AG08 — long-term memory through tools. One file per tenant (the host sets the tenant; the model
// cannot pick another). Entries are keyed: upsert updates in place (version + updated_at) instead of
// appending. Each entry carries its source and date. Anything that looks like a credential or a
// personal identifier is refused.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";

const SECRET_PATTERNS = [
  [/sk-[A-Za-z0-9]{16,}/, "khóa API"],
  [/\bbearer\s+[A-Za-z0-9._-]{10,}/i, "token"],
  [/(mật khẩu|password|passwd|api[_ -]?key|secret|token)\s*[:=]/i, "mật khẩu/khóa"],
  [/\b\d{12}\b/, "số CCCD"],
  [/\b(?:\d{4}[ -]?){3}\d{4}\b/, "số thẻ"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i, "khóa dạng UUID"],
];

export const MEMORY_TOOLS = [
  {
    type: "function",
    function: {
      name: "memory_view",
      description: "Đọc ghi chú dài hạn của nhóm (bài học khi dùng tool, quy ước xử lý). Trả về các mục khớp từ khóa, mỗi mục có nguồn và ngày.",
      parameters: { type: "object", properties: { query: { type: "string", description: "Từ khóa; chuỗi rỗng để xem tất cả (tối đa 10 mục)" } }, required: ["query"], additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "memory_upsert",
      description: "Lưu hoặc cập nhật MỘT bài học dùng lại được cho các hồ sơ sau (không lưu dữ liệu cá nhân, số giấy tờ, mật khẩu hay khóa). Cùng key thì cập nhật, không tạo mục mới.",
      parameters: {
        type: "object",
        properties: {
          key: { type: "string", description: "kebab-case, 3–60 ký tự, ví dụ check-documents-health-inpatient" },
          value: { type: "string", description: "Nội dung ngắn (≤ 400 ký tự)" },
        },
        required: ["key", "value"],
        additionalProperties: false,
      },
    },
  },
];

export function createMemory({ dir, tenant }) {
  if (!/^[a-z0-9-]{3,40}$/.test(tenant)) throw new Error(`tenant không hợp lệ: ${tenant}`);
  const file = path.join(dir, `${tenant}.json`);
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { tenant, entries: {} });
  const write = (db) => { mkdirSync(dir, { recursive: true }); writeFileSync(`${file}.tmp`, JSON.stringify(db, null, 2)); renameSync(`${file}.tmp`, file); };
  return {
    file,
    tenant,
    view(query = "") {
      const q = query.toLowerCase().split(/\s+/).filter(Boolean);
      const all = Object.entries(read().entries).map(([key, e]) => ({ key, ...e }));
      return all.filter((e) => !q.length || q.some((w) => `${e.key} ${e.value}`.toLowerCase().includes(w))).slice(0, 10);
    },
    upsert({ key, value, source }) {
      if (!/^[a-z0-9-]{3,60}$/.test(key)) return { ok: false, error: "key phải là kebab-case 3–60 ký tự (a-z, 0-9, -)." };
      if (!value?.trim() || value.length > 400) return { ok: false, error: "value cần 1–400 ký tự." };
      const hit = SECRET_PATTERNS.find(([re]) => re.test(`${key} ${value}`));
      if (hit) return { ok: false, error: `Từ chối lưu: nội dung giống ${hit[1]}. Bộ nhớ không giữ thông tin xác thực hay định danh cá nhân.` };
      const db = read();
      const now = new Date().toISOString().slice(0, 10);
      const prev = db.entries[key];
      db.entries[key] = { value, source, created_at: prev?.created_at ?? now, updated_at: now, version: (prev?.version ?? 0) + 1 };
      write(db);
      return { ok: true, action: prev ? "updated" : "created", key, version: db.entries[key].version };
    },
  };
}
