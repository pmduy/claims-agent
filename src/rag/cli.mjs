// npm run rag:index            → rebuild data/kb/index.json from data/kb/HD-*.md + policy wordings
// npm run rag:ask -- "câu hỏi" [--gen deepseek] [--product auto|health] [--k 3]
import { chunkDocs } from "./corpus.mjs";
import { buildIndex, saveIndex } from "./index.mjs";
import { answer } from "./answer.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const arg = (k, d) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : d; };
if (cmd === "index") {
  const chunks = chunkDocs();
  const file = saveIndex(buildIndex(chunks));
  console.log(`indexed ${chunks.length} chunks from ${new Set(chunks.map((c) => c.doc_id)).size} documents → ${file}`);
} else if (cmd === "ask") {
  const q = rest.filter((x, i) => !x.startsWith("--") && !rest[i - 1]?.startsWith("--")).join(" ");
  const gen = arg("gen", "extractive");
  const chat = gen === "deepseek" ? (await import("../lib/providers/deepseek.mjs")).deepseekChat : undefined;
  const r = await answer(q, { gen, chat, product: arg("product"), k: Number(arg("k", 3)) });
  console.log(`Hỏi: ${q}\nTruy xuất: ${r.retrieved.map((x) => `${x.id} (${x.score})`).join(", ")}\nĐộ phủ: ${r.confidence.coverage}${r.abstained_by ? ` → từ chối tại ${r.abstained_by}` : ""}\n\nTrả lời: ${r.answer}\n\nKiểm tra trích dẫn: ${r.verify.ok ? "đạt" : r.verify.problems.join("; ")}${r.usage ? `\nToken: ${r.usage.prompt_tokens} vào / ${r.usage.completion_tokens} ra` : " · 0 đ (offline)"}`);
} else {
  console.error("usage: node src/rag/cli.mjs index | ask \"câu hỏi\" [--gen deepseek]");
  process.exit(2);
}
