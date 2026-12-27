#!/usr/bin/env node
// Streamable HTTP transport for claims-db: one POST /mcp endpoint, stateless (a fresh server per
// request), bound to 127.0.0.1. Auth: a bearer token is required and the SERVER maps it to a role
// and scope — the client cannot pick its own role (headers like X-Role are ignored).
//   CLAIMS_MCP_TOKENS="<token>:triage_agent:auto,<token2>:auditor:all"   (set by the operator)
// Tokens are compared by SHA-256 and never logged; the audit log records only the role.
import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildServer } from "./server.mjs";

const sha = (s) => createHash("sha256").update(s).digest();

export function parseTokens(spec = process.env.CLAIMS_MCP_TOKENS ?? "") {
  return spec.split(",").map((e) => e.trim()).filter(Boolean).map((e) => {
    const [token, role = "triage_agent", scope = "all"] = e.split(":");
    if (!token || token.length < 16) throw new Error("CLAIMS_MCP_TOKENS: each token must be at least 16 characters");
    return { hash: sha(token), role, scope };
  });
}

function authenticate(req, tokens) {
  const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "");
  if (!m) return null;
  const h = sha(m[1]);
  return tokens.find((t) => timingSafeEqual(t.hash, h)) ?? null;
}

export function startHttpServer({ port = Number(process.env.CLAIMS_MCP_PORT ?? 3939), tokens = parseTokens() } = {}) {
  if (!tokens.length) throw new Error("CLAIMS_MCP_TOKENS is empty: refusing to start an unauthenticated HTTP server");
  const srv = http.createServer(async (req, res) => {
    const deny = (code, msg) => { res.writeHead(code, { "content-type": "application/json", ...(code === 401 ? { "www-authenticate": "Bearer" } : {}) }); res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: msg }, id: null })); };
    if (new URL(req.url, "http://x").pathname !== "/mcp") return deny(404, "Not found: dùng POST /mcp");
    if (req.method !== "POST") return deny(405, "Chỉ hỗ trợ POST /mcp (chế độ stateless, không có luồng GET/SSE)");
    const who = authenticate(req, tokens);
    if (!who) return deny(401, "Thiếu hoặc sai bearer token. Lấy token từ người vận hành; không thử token khác.");
    let body = "";
    for await (const chunk of req) { body += chunk; if (body.length > 1e6) return deny(413, "Request quá lớn"); }
    const server = buildServer({ role: who.role, scope: who.scope }); // role comes from the token only
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, JSON.parse(body || "null"));
  });
  return new Promise((resolve) => srv.listen(port, "127.0.0.1", () => resolve({ server: srv, url: `http://127.0.0.1:${srv.address().port}/mcp`, close: () => new Promise((r) => srv.close(r)) })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { url } = await startHttpServer();
  console.error(`claims-db MCP (Streamable HTTP) ready at ${url}`);
}
