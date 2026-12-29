// Provider selection. LLM_PROVIDER=deepseek (default) | claude.
// Every provider exposes extract() and coverage() returning { ok, data, reason?, usage? }.
export async function getProvider(name = process.env.LLM_PROVIDER || "deepseek") {
  if (name === "deepseek") return (await import("./deepseek.mjs")).deepseek;
  if (name === "claude") return (await import("./claude.mjs")).claude; // SDK loaded only when used
  throw new Error(`Unknown LLM_PROVIDER "${name}" (deepseek, claude)`);
}
