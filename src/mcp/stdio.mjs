#!/usr/bin/env node
// stdio transport: the host spawns this process and talks JSON-RPC over stdin/stdout.
// Logs go to stderr only (stdout belongs to the protocol).
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildServer } from "./server.mjs";

const server = buildServer();
await server.connect(new StdioServerTransport());
console.error(`claims-db MCP ready (role=${process.env.CLAIMS_MCP_ROLE ?? "triage_agent"}, scope=${process.env.CLAIMS_MCP_SCOPE ?? "all"})`);
