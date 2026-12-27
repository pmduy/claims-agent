// T02 — a client calling the claims-db server over both transports, using all three primitives.
// Records the JSON-RPC exchange to CLIENT-LOG.md. No API key needed.
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";
import { startHttpServer, parseTokens } from "../../src/mcp/http.mjs";

process.env.CLAIMS_STATE_DIR = mkdtempSync(path.join(tmpdir(), "claims-t02-"));
const here = path.dirname(fileURLToPath(import.meta.url));
const short = (m) => {
  const s = JSON.stringify(m);
  return s.length > 300 ? s.slice(0, 300) + ` … (${s.length} ký tự)` : s;
};

async function session(label, opts) {
  const trace = [];
  const db = await connectClaimsDb({ ...opts, trace: (dir, m) => trace.push(`${dir} ${short(m)}`) });
  const c = db.client;
  const info = c.getServerVersion();
  const caps = Object.keys(c.getServerCapabilities() ?? {});
  const tools = db.mcpTools.map((t) => t.name);
  const templates = (await c.listResourceTemplates()).resourceTemplates.map((r) => r.uriTemplate);
  const prompts = (await c.listPrompts()).prompts.map((p) => p.name);
  const tool = await db.call("search_policy_clauses", { policy_id: "POL-AUTO-001", query: "ngập nước động cơ", k: 1 });
  const resource = await c.readResource({ uri: "claim://CLM-002" });
  const prompt = await c.getPrompt({ name: "triage-claim", arguments: { claim_id: "CLM-002" } });
  await db.close();
  return [
    `## ${label}`, "",
    `- Server: \`${info.name}@${info.version}\`, capabilities: ${caps.map((x) => `\`${x}\``).join(", ")}`,
    `- **Tools** (model gọi): ${tools.map((x) => `\`${x}\``).join(", ")}`,
    `- **Resources** (host/người dùng đính kèm): ${templates.map((x) => `\`${x}\``).join(", ")}`,
    `- **Prompts** (người dùng chọn, như slash command): ${prompts.map((x) => `\`${x}\``).join(", ")}`, "",
    "| primitive | lời gọi | kết quả |", "|---|---|---|",
    `| tool | \`tools/call search_policy_clauses\` | ${tool.isError ? "LỖI" : "ok"} — ${tool.text.replace(/\s+/g, " ").slice(0, 120)}… |`,
    `| resource | \`resources/read claim://CLM-002\` | ok — ${resource.contents[0].mimeType}, ${resource.contents[0].text.length} ký tự |`,
    `| prompt | \`prompts/get triage-claim\` | ok — ${prompt.messages.length} message, bắt đầu: "${prompt.messages[0].content.text.slice(0, 80)}…" |`, "",
    "<details><summary>JSON-RPC trace (client → server / ← server)</summary>", "", "```", ...trace, "```", "</details>", "",
  ];
}

const token = randomBytes(24).toString("hex"); // throwaway token for this run; never written to the log
const http = await startHttpServer({ port: 0, tokens: parseTokens(`${token}:triage_agent:all`) });
const md = [
  "# T02 — client gọi claims-db qua MCP", "",
  `Sinh bởi \`npm run eval:t02\` lúc ${new Date().toISOString()}. Host/client: \`src/agent/mcp-bridge.mjs\`; server: \`src/mcp/server.mjs\`.`, "",
  ...(await session("1. stdio — host chạy server như tiến trình con (`src/mcp/stdio.mjs`)", { transport: "stdio", role: "triage_agent" })),
  ...(await session("2. Streamable HTTP — `POST /mcp` trên 127.0.0.1, bearer token (`src/mcp/http.mjs`)", { transport: "http", url: http.url, token })),
];
await http.close();
const out = md.join("\n");
if (out.includes(token)) throw new Error("token leaked into the log");
writeFileSync(path.join(here, "CLIENT-LOG.md"), out);
console.log(out.split("<details>")[0]);
