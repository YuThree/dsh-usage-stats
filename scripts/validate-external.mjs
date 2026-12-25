/**
 * Validate one external stats JSON file against the DSH contract.
 *
 *   node scripts/validate-external.mjs <file.json> [--project <dshPath>]
 *
 * Prints the accepted/rejected record counts, totals and every warning, and
 * exits non-zero when the payload itself is unusable (per-record rejections do
 * not fail the command, but are reported).
 */
import { readFileSync } from "node:fs";
import { validateExternalPayload } from "../lib/external.js";

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
if (file === void 0) {
	console.error("usage: node scripts/validate-external.mjs <file.json> [--project <dshPath>]");
	process.exit(2);
}
const projectIndex = args.indexOf("--project");
const expectedProjectPath = projectIndex !== -1 ? args[projectIndex + 1] : null;

let raw;
try {
	raw = JSON.parse(readFileSync(file, "utf8"));
} catch (error) {
	console.error(`✗ cannot parse ${file}: ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}
const result = validateExternalPayload(raw, { file, expectedProjectPath, now: Date.now() });
const tokens = result.records.reduce((sum, record) => sum + record.totalTokens, 0);
const cost = result.records.reduce((sum, record) => sum + (record.cost ?? 0), 0);
const unpriced = result.records.reduce((sum, record) => sum + record.unpricedTokens, 0);
console.log(`platform      ${result.platform ?? "?"} (${result.displayName ?? ""})`);
console.log(`project       ${result.projectPath ?? "?"}`);
console.log(`computedAt    ${result.computedAtRaw ?? "?"}`);
console.log(`records       ${result.records.length} accepted, ${result.rejected} rejected`);
console.log(`totals        ${tokens} tokens, CNY ${cost.toFixed(2)}${unpriced > 0 ? `, ${unpriced} unpriced tokens` : ""}`);
const warnings = result.issues.filter((issue) => issue.level === "warning");
const errors = result.issues.filter((issue) => issue.level === "error");
for (const issue of warnings) console.log(`  warn  [${issue.code}] ${issue.message}`);
for (const issue of errors) console.log(`  error [${issue.code}] ${issue.message}`);
if (!result.ok) {
	console.error("✗ payload rejected");
	process.exit(1);
}
if (result.rejected > 0 || errors.length > 0) {
	console.error("✗ some records were rejected");
	process.exit(3);
}
console.log(`✓ valid (${warnings.length} warnings)`);
