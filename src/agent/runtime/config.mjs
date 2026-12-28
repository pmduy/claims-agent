// Loads config/agent.json; overrides (CLI flags, evals) are merged per section.
import { readFileSync } from "node:fs";
import { p } from "../../lib/paths.mjs";

export function loadConfig(overrides = {}) {
  const base = JSON.parse(readFileSync(p("config/agent.json"), "utf8"));
  const out = { ...base };
  for (const [k, v] of Object.entries(overrides)) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...base[k], ...v } : v;
  }
  return out;
}

export const ROUTE_TO_STATUS = { fast_track: "triaged_fast_track", request_documents: "documents_requested", adjuster_review: "sent_to_adjuster" };
