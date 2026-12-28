// Connects to the claims-db MCP server and turns its tools into strict Claude tool definitions.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../mcp/server.mjs";
import { p } from "../lib/paths.mjs";

// Keywords strict tool schemas do not accept. The MCP server still enforces them (zod) and returns
// an actionable is_error result, so dropping them here loses no safety.
const DROP = ["$schema", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems", "pattern", "format", "default"];

export function strictify(schema) {
  const walk = (n) => {
    if (Array.isArray(n)) return n.map(walk);
    if (!n || typeof n !== "object") return n;
    const out = {};
    for (const [k, v] of Object.entries(n)) if (!DROP.includes(k)) out[k] = walk(v);
    if (out.type === "object") {
      out.additionalProperties = false;
      out.required = Object.keys(out.properties ?? {});
    }
    return out;
  };
  return walk(schema);
}

export function toClaudeTools(mcpTools) {
  return mcpTools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: strictify(t.inputSchema),
    strict: true,
  }));
}

/** Same tools in the OpenAI-compatible format (DeepSeek and others): function tools, strict-shaped schema. */
export function toOpenAITools(mcpTools) {
  return mcpTools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: strictify(t.inputSchema) } }));
}

/** stdio (separate process, as a real host does), http (Streamable HTTP; role comes from the token),
 *  or in-memory (tests, evals). `trace(direction, message)` sees every JSON-RPC message. */
export async function connectClaimsDb({ transport = "stdio", role = "triage_agent", scope = "all", url, token, headers = {}, trace, env = {} } = {}) {
  const client = new Client({ name: "claims-agent-host", version: "0.1.0" });
  const traced = (t) => {
    if (!trace) return t;
    const send = t.send.bind(t);
    t.send = (m, o) => { trace("→", m); return send(m, o); };
    let handler;
    Object.defineProperty(t, "onmessage", { configurable: true, get: () => handler, set: (fn) => { handler = fn && ((m, x) => { trace("←", m); fn(m, x); }); } });
    return t;
  };
  if (transport === "http") {
    await client.connect(traced(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } } })));
  } else if (transport === "memory") {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await buildServer({ role, scope }).connect(a);
    await client.connect(b);
  } else {
    await client.connect(traced(new StdioClientTransport({
      command: process.execPath,
      args: [p("src/mcp/stdio.mjs")],
      env: { ...process.env, ...env, CLAIMS_MCP_ROLE: role, CLAIMS_MCP_SCOPE: scope },
      stderr: "ignore",
    })));
  }
  const tools = [];
  let cursor;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor);
  const readOnly = new Set(tools.filter((t) => t.annotations?.readOnlyHint === true).map((t) => t.name));
  return {
    client, mcpTools: tools, claudeTools: toClaudeTools(tools), openaiTools: toOpenAITools(tools), readOnly,
    async call(name, input) {
      const r = await client.callTool({ name, arguments: input });
      return { isError: !!r.isError, text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n") };
    },
    close: () => client.close(),
  };
}
