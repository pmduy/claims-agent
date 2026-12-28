// M01 — collision check for parallel sessions: every session branch must touch only the files it
// owns, and no two branches may touch the same file. Run before merging.
// Usage: node evals/m01-sessions/check.mjs [base]
import { execFileSync } from "node:child_process";

const base = process.argv[2] ?? "2d09545";
const OWNERS = {
  "m01/tests": ["test/multi-edge.test.mjs"],
  "m01/docs": ["docs/MULTI-RUNBOOK.md"],
  "m01/review": ["evals/m01-sessions/REVIEW-untrusted-input.md"],
};
const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const touched = {};
let bad = 0;
for (const [branch, owned] of Object.entries(OWNERS)) {
  const files = git("diff", "--name-only", `${base}..${branch}`).split("\n").filter(Boolean);
  touched[branch] = files;
  const outside = files.filter((f) => !owned.includes(f));
  const commits = git("rev-list", "--count", `${base}..${branch}`);
  console.log(`${branch}: ${commits} commit(s), files ${JSON.stringify(files)}${outside.length ? `  ✗ outside ownership: ${outside.join(", ")}` : "  ✓ only owned files"}`);
  bad += outside.length;
}
const all = Object.values(touched).flat();
const dup = [...new Set(all.filter((f, i) => all.indexOf(f) !== i))];
console.log(dup.length ? `✗ same file in two sessions: ${dup.join(", ")}` : "✓ no file touched by two sessions");
process.exit(bad || dup.length ? 1 : 0);
