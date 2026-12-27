// T02 — a small MCP host with a web page, for a screenshot of a client calling claims-db.
// The page asks this process to run a real MCP session; this process is the MCP client and talks to
// the claims-db server over stdio (child process) or Streamable HTTP (local server, random token).
// The token never leaves this process. Run: npm run demo:t02  → http://127.0.0.1:4545
import http from "node:http";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { connectClaimsDb } from "../../src/agent/mcp-bridge.mjs";
import { startHttpServer, parseTokens } from "../../src/mcp/http.mjs";

process.env.CLAIMS_STATE_DIR = mkdtempSync(path.join(tmpdir(), "claims-t02w-"));
const token = randomBytes(24).toString("hex");
const mcpHttp = await startHttpServer({ port: 0, tokens: parseTokens(`${token}:triage_agent:all`) });

async function runSession(transport, claimId) {
  const trace = [];
  const t0 = Date.now();
  const opts = transport === "http" ? { transport, url: mcpHttp.url, token } : { transport: "stdio", role: "triage_agent" };
  const db = await connectClaimsDb({ ...opts, trace: (d, m) => trace.push({ ms: Date.now() - t0, dir: d, method: m.method ?? (m.result ? "result" : m.error ? "error" : "?"), id: m.id ?? null, size: JSON.stringify(m).length }) });
  const c = db.client;
  const claim = await db.call("get_claim", { claim_id: claimId });
  const parsed = claim.isError ? null : { policy_id: /policy_id: (\S+)/.exec(JSON.parse(claim.text).policy)?.[1] };
  const clauses = parsed ? await db.call("search_policy_clauses", { policy_id: parsed.policy_id, query: "ngập nước động cơ", k: 2 }) : null;
  const bad = await db.call("get_claim", { claim_id: "CLM-999" });
  const resource = await c.readResource({ uri: `policy://${parsed?.policy_id ?? "POL-AUTO-001"}` });
  const prompt = await c.getPrompt({ name: "triage-claim", arguments: { claim_id: claimId } });
  const out = {
    transport: transport === "http" ? `Streamable HTTP · ${mcpHttp.url} · Bearer ••••` : "stdio · node src/mcp/stdio.mjs",
    server: c.getServerVersion(),
    capabilities: Object.keys(c.getServerCapabilities() ?? {}),
    tools: db.mcpTools.map((t) => ({ name: t.name, readOnly: !!t.annotations?.readOnlyHint })),
    templates: (await c.listResourceTemplates()).resourceTemplates.map((r) => r.uriTemplate),
    prompts: (await c.listPrompts()).prompts.map((p) => p.name),
    calls: [
      { kind: "tool", call: `get_claim({claim_id:"${claimId}"})`, isError: claim.isError, text: claim.text.slice(0, 400) },
      clauses && { kind: "tool", call: `search_policy_clauses({policy_id:"${parsed.policy_id}", query:"ngập nước động cơ", k:2})`, isError: clauses.isError, text: clauses.text.slice(0, 300) },
      { kind: "tool", call: `get_claim({claim_id:"CLM-999"})`, isError: bad.isError, text: bad.text },
      { kind: "resource", call: `resources/read ${resource.contents[0].uri}`, isError: false, text: resource.contents[0].text.slice(0, 200) },
      { kind: "prompt", call: `prompts/get triage-claim({claim_id:"${claimId}"})`, isError: false, text: prompt.messages[0].content.text.slice(0, 200) },
    ].filter(Boolean),
    trace,
  };
  await db.close();
  const s = JSON.stringify(out);
  if (s.includes(token)) throw new Error("token leaked");
  return out;
}

const PAGE = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>claims-db · MCP client</title>
<style>
*{box-sizing:border-box}body{margin:0;font:14px/1.45 -apple-system,system-ui,sans-serif;background:#0f1419;color:#d8dee6}
header{padding:14px 20px;background:#151c24;border-bottom:1px solid #26313d;display:flex;gap:14px;align-items:center;flex-wrap:wrap}
h1{font-size:16px;margin:0}select,input,button{font:inherit;padding:6px 10px;border-radius:6px;border:1px solid #33414f;background:#1c2530;color:inherit}
button{background:#2b6cb0;border-color:#2b6cb0;color:#fff;cursor:pointer}main{padding:16px 20px;display:grid;gap:14px}
.card{background:#151c24;border:1px solid #26313d;border-radius:8px;padding:12px 14px}.card h2{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#8aa0b4;margin:0 0 8px}
.pill{display:inline-block;padding:2px 8px;border-radius:99px;background:#1f2b38;margin:2px 4px 2px 0;font:12px ui-monospace,Menlo,monospace}.ro{color:#7fd3a0}.rw{color:#f0b46b}
.call{border-top:1px solid #222c37;padding:8px 0}.call:first-of-type{border-top:0}.k{font:11px ui-monospace,Menlo,monospace;padding:1px 6px;border-radius:4px;background:#24384d;margin-right:6px}
code,pre{font:12px ui-monospace,Menlo,monospace}pre{white-space:pre-wrap;margin:4px 0 0;color:#b9c4cf;max-height:90px;overflow:hidden}
.ok{color:#7fd3a0}.err{color:#ff8a80}table{border-collapse:collapse;width:100%;font:12px ui-monospace,Menlo,monospace}td{padding:2px 8px 2px 0}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
</style></head><body>
<header><h1>claims-db · MCP client</h1>
<label>Transport <select id="t"><option value="stdio">stdio</option><option value="http">Streamable HTTP</option></select></label>
<label>Hồ sơ <input id="c" value="CLM-002" size="8"></label><button id="go">Kết nối &amp; gọi</button><span id="st"></span></header>
<main id="out"></main>
<script>
const $=s=>document.querySelector(s);const esc=s=>String(s).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
async function go(){$("#st").textContent="đang kết nối…";const r=await fetch("/api/session?transport="+$("#t").value+"&claim="+encodeURIComponent($("#c").value));const d=await r.json();
if(d.error){$("#st").innerHTML='<span class="err">'+esc(d.error)+'</span>';return}
$("#st").innerHTML='<span class="ok">● đã kết nối</span> '+esc(d.transport);
$("#out").innerHTML=\`<div class="grid"><div class="card"><h2>initialize</h2><div>server <code>\${esc(d.server.name)}@\${esc(d.server.version)}</code></div><div>capabilities: \${d.capabilities.map(x=>'<span class="pill">'+x+'</span>').join("")}</div></div>
<div class="card"><h2>Primitives</h2><div>Tools: \${d.tools.map(t=>'<span class="pill '+(t.readOnly?'ro':'rw')+'">'+t.name+'</span>').join("")}</div><div>Resources: \${d.templates.map(x=>'<span class="pill">'+esc(x)+'</span>').join("")}</div><div>Prompts: \${d.prompts.map(x=>'<span class="pill">'+x+'</span>').join("")}</div></div></div>
<div class="card"><h2>Lời gọi</h2>\${d.calls.map(c=>'<div class="call"><span class="k">'+c.kind+'</span><code>'+esc(c.call)+'</code> → <b class="'+(c.isError?'err':'ok')+'">'+(c.isError?'isError: true':'ok')+'</b><pre>'+esc(c.text)+'</pre></div>').join("")}</div>
<div class="card"><h2>JSON-RPC trace (\${d.trace.length} message)</h2><table>\${d.trace.map(m=>'<tr><td>+'+m.ms+'ms</td><td>'+(m.dir=="→"?"client → server":"server → client")+'</td><td>'+esc(m.method)+'</td><td>id '+(m.id??"–")+'</td><td>'+m.size+' B</td></tr>').join("")}</table></div>\`}
$("#go").onclick=go;go();
</script></body></html>`;

const ui = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/api/session") {
    try {
      const claim = /^CLM-\d{3}$/.test(u.searchParams.get("claim") ?? "") ? u.searchParams.get("claim") : "CLM-002";
      const out = await runSession(u.searchParams.get("transport") === "http" ? "http" : "stdio", claim);
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
});
const port = Number(process.env.PORT ?? 4545);
ui.listen(port, "127.0.0.1", () => console.log(`MCP client UI at http://127.0.0.1:${port}`));
