// Provider selection. LLM_PROVIDER=offline (default) | claude | deepseek.
// Every provider exposes extract() and coverage() returning { ok, data, reason?, usage? }.
import { extractOffline, coverageOffline } from "./offline.mjs";

export const offline = {
  name: "offline",
  async extract(claim, policy) {
    return { ok: true, data: extractOffline(claim, policy) };
  },
  async coverage(claim, policy, extraction, _clauses, ruleCheck) {
    try {
      return { ok: true, data: coverageOffline(claim, policy, extraction, ruleCheck) };
    } catch (e) {
      return { ok: false, reason: `offline_rule_error: ${e.message}` };
    }
  },
  clauseSet: (policy) => policy.clauses, // rules cite any clause of the policy, so check against all
};

export async function getProvider(name = process.env.LLM_PROVIDER ?? "offline") {
  if (name === "offline") return offline;
  if (name === "claude") return (await import("./claude.mjs")).claude; // SDK loaded only when used
  if (name === "deepseek") return (await import("./deepseek.mjs")).deepseek;
  throw new Error(`Unknown LLM_PROVIDER "${name}" (offline, claude, deepseek)`);
}
