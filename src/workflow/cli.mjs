// npm run wf:run -- CLM-102 [--provider deepseek|claude] [--file data/claims/claims.jsonl]
import { p } from "../lib/paths.mjs";
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
process.env.CLAIMS_DATA_FILE ??= p(opt("file", "data/samples/test-claims.jsonl"));
const { runIntake } = await import("./intake.mjs");
const id = args.find((a) => /^CLM-/.test(a)) ?? "CLM-102";
const r = await runIntake(id, { provider: opt("provider", undefined), log: (s) => console.log(s) });
console.log(`\n⇒ ${r.route}${r.stopped_at ? ` (dừng tại ${r.stopped_at})` : ""} · ${r.ms} ms · token ${r.usage.prompt_tokens}/${r.usage.completion_tokens} · trace ${r.trace_file}`);
if (r.letter) console.log(`\nThư nháp (chờ người duyệt):\n${r.letter}`);
