/**
 * dsh-usage-stats — external platform stats ingestion.
 *
 * External tools (other coding agents, image/drawing platforms, …) drop a
 * standardized JSON file describing their own token usage and spend for one
 * project. This module discovers those files, validates the payload against
 * the published contract (`docs/external-stats.example.json`, schemaVersion 1), and
 * normalizes them into per-day records the project view can overlay on the
 * native DSH usage.
 *
 * Two drop locations are supported:
 *   <workspace>/.dsh-usage/external/<platform>.json   — file location decides
 *       the project (a file inside a project directory belongs to it);
 *   $DSH_HOME/storages/usage-stats-external/**\/*.json — central drop, the
 *       project comes from `project.dshPath` in the payload.
 *
 * Validation is strict per record but tolerant per source: a bad record is
 * rejected and reported, the rest of the file still counts. Files are parsed
 * only when their (mtime, size) pair changes, so the panel can re-scan on
 * every refresh without re-reading megabyte exports.
 *
 * @module dsh-usage-stats/external
 */

import { lstat, readFile, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { estimate, priceFor, tariffAt } from "./pricing.js";

/** Contract version accepted from external producers. */
export const EXTERNAL_SCHEMA_VERSION = 1;
/** Largest external file accepted, in bytes. */
export const MAX_EXTERNAL_FILE_BYTES = 2 * 1024 * 1024;
/** Largest record array accepted from one file. */
export const MAX_EXTERNAL_RECORDS = 400;
/** Largest sample array accepted for one record. */
export const MAX_SAMPLES_PER_RECORD = 20000;
/** Largest number of samples accepted across one payload. */
export const MAX_TOTAL_SAMPLES = 60000;
/** Largest project path accepted from an untrusted payload. */
const MAX_PROJECT_PATH_LENGTH = 4096;
/** Largest number of candidate files scanned per drop root. */
const MAX_FILES_PER_ROOT = 500;
/** Currency codes are short ISO-style tokens; anything else is not a currency. */
const CURRENCY_RE = /^[A-Z]{3,8}$/;
/** A source whose computedAt is older than this is reported as stale. */
export const EXTERNAL_STALE_MS = 30 * 60 * 1000;
/** A source whose computedAt is older than this is reported as expired. */
export const EXTERNAL_EXPIRED_MS = 24 * 60 * 60 * 1000;
/** Allowed slack when checking `amount.peak + amount.idle` against `value`. */
const AMOUNT_TOLERANCE = 0.02;
/** Platform display split vs. samples-derived split divergence that warns. */
const SPLIT_DIVERGENCE_PERCENT = 5;

const PLATFORM_ID_RE = /^[a-z0-9][a-z0-9-]{1,30}$/;
const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Parsed-file cache, keyed by absolute path; invalidated by mtime + size. */
const fileCache = new Map();

/** Clear the parse cache (tests). */
export function clearExternalCache() {
	fileCache.clear();
}

/** DSH home directory, matching the server half's cache location. */
export function dshHomePath() {
	return process.env.DSH_HOME ?? join(homedir(), ".dsh");
}

/**
 * The directory roots the plugin watches.
 * @param workspacePaths - absolute workspace paths from the workspace registry.
 * @returns array of `{ dir, kind, expectedProjectPath }`.
 */
export function externalRoots(workspacePaths) {
	const roots = [];
	for (const workspacePath of workspacePaths) {
		if (typeof workspacePath !== "string" || !workspacePath.startsWith("/")) continue;
		roots.push({
			dir: join(workspacePath, ".dsh-usage", "external"),
			kind: "workspace",
			expectedProjectPath: workspacePath
		});
	}
	roots.push({
		dir: join(dshHomePath(), "storages", "usage-stats-external"),
		kind: "central",
		expectedProjectPath: null
	});
	return roots;
}

/** Strict ISO epoch parse: the value must carry an explicit zone offset. */
export function parseInstant(value) {
	if (typeof value !== "string" || !ISO_INSTANT_RE.test(value)) return null;
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
}

/** Non-negative safe integer or null. */
function countOf(value) {
	return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** Token buckets of one record/sample, lenient about missing keys (→ 0). */
function bucketsOf(raw, issues, where) {
	const buckets = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	for (const key of ["input", "output", "cacheRead", "cacheWrite"]) {
		if (raw === null || typeof raw !== "object" || raw[key] === void 0) continue;
		const value = countOf(raw[key]);
		if (value === null) {
			issues.push({ level: "error", code: "token-not-count", message: `${where}: tokens.${key} is not a non-negative integer`, recordId: where });
			return null;
		}
		buckets[key] = value;
	}
	return buckets;
}

/** Total tokens of a bucket set. */
function totalOf(buckets) {
	return buckets.input + buckets.output + buckets.cacheRead + buckets.cacheWrite;
}

/**
 * Derive the peak/idle token split from per-sample timestamps using the DSH
 * tariff rules (Beijing time), so a platform that only reports samples does
 * not need to implement the calendar itself.
 * @returns `{ peak, idle, total, issues }`; issues are warnings/errors.
 */
function splitFromSamples(samples, recordId) {
	const issues = [];
	let peak = 0;
	let idle = 0;
	let total = 0;
	let count = 0;
	const peakBuckets = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	const idleBuckets = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	for (const sample of samples) {
		if (sample === null || typeof sample !== "object") {
			issues.push({ level: "error", code: "sample-not-object", message: `${recordId}: sample is not an object`, recordId });
			continue;
		}
		const at = parseInstant(sample.time);
		if (at === null) {
			issues.push({ level: "error", code: "sample-bad-time", message: `${recordId}: sample time missing or without zone offset`, recordId });
			continue;
		}
		const buckets = bucketsOf(sample, issues, recordId);
		if (buckets === null) continue;
		const n = totalOf(buckets);
		total += n;
		count += 1;
		const target = tariffAt(at) === "peak" ? peakBuckets : idleBuckets;
		target.input += buckets.input;
		target.output += buckets.output;
		target.cacheRead += buckets.cacheRead;
		target.cacheWrite += buckets.cacheWrite;
		if (target === peakBuckets) peak += n;
		else idle += n;
	}
	return { peak, idle, total, count, peakBuckets, idleBuckets, issues };
}

/**
 * Model id hinted by an external producer's `amount.basis`, when that basis
 * claims the DeepSeek-official price list (e.g. `deepseek-official-v4.1-flash-1017`).
 * The DSH price list can then re-price the same token workload and flag a
 * calendar/basis mismatch without ever overriding the platform's amount.
 */
function pricedModelFromBasis(basis) {
	if (typeof basis !== "string" || !/deepseek[-_]official/i.test(basis)) return null;
	const match = basis.match(/(v?\d+(?:\.\d+)?-flash(?:-vision-exp)?|v?\d+(?:\.\d+)?-pro)/i);
	if (match === null) return null;
	const slug = match[1].toLowerCase().replace(/^v/, "");
	const suffix = slug.replace(/^\d+(?:\.\d+)?-/, "");
	// Price-list versions and model ids do not always line up ("v4.1-flash"
	// vs "deepseek-v4-flash" / "deepseek-flash"); probe the aliases the DSH
	// price list actually knows before giving up.
	const candidates = [
		`deepseek-v${slug}`,
		`deepseek-v${slug.replace(/\.\d+/, "")}`,
		`deepseek-${suffix}`
	];
	for (const candidate of candidates) {
		const price = priceFor(`deepseek-official/${candidate}`);
		if (price !== null) return { model: candidate, price };
	}
	return null;
}

/**
 * Validate one external producer payload.
 *
 * @param raw - parsed JSON value.
 * @param options - `{ file, expectedProjectPath, now }`; `expectedProjectPath`
 *   forces attribution by drop location (workspace drop).
 * @returns validation result; `ok` means the payload itself is usable (some
 *   records may still be rejected and reported through `issues`).
 */
export function validateExternalPayload(raw, options = {}) {
	const file = typeof options.file === "string" ? options.file : "";
	const now = Number.isFinite(options.now) ? options.now : Date.now();
	const issues = [];
	const fail = (code, message) => {
		issues.push({ level: "error", code, message });
		return { ok: false, platform: null, projectPath: null, records: [], issues, rejected: 0 };
	};
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return fail("payload-not-object", `${file}: payload is not a JSON object`);
	if (raw.schemaVersion !== EXTERNAL_SCHEMA_VERSION) return fail("schema-version", `${file}: schemaVersion must be ${EXTERNAL_SCHEMA_VERSION}`);
	const platform = typeof raw.platform === "string" ? raw.platform.trim() : "";
	if (!PLATFORM_ID_RE.test(platform)) return fail("platform-id", `${file}: platform must match ${PLATFORM_ID_RE}`);
	const computedAt = parseInstant(raw.computedAt);
	if (computedAt === null) return fail("computed-at", `${file}: computedAt must be an ISO instant with a zone offset`);
	if (computedAt > now + 10 * 60 * 1000) {
		issues.push({ level: "warning", code: "computed-at-future", message: `${file}: computedAt is in the future (${raw.computedAt})` });
	}
	const project = raw.project !== null && typeof raw.project === "object" ? raw.project : null;
	const payloadProjectPath = project !== null && typeof project.dshPath === "string" ? project.dshPath.trim() : "";
	if (payloadProjectPath !== "" && !payloadProjectPath.startsWith("/")) return fail("project-path", `${file}: project.dshPath must be an absolute path`);
	if (payloadProjectPath.length > MAX_PROJECT_PATH_LENGTH) return fail("project-path-length", `${file}: project.dshPath exceeds ${MAX_PROJECT_PATH_LENGTH} characters`);
	const expectedProjectPath = typeof options.expectedProjectPath === "string" ? options.expectedProjectPath : null;
	let projectPath = expectedProjectPath ?? payloadProjectPath;
	if (expectedProjectPath !== null && payloadProjectPath !== "" && payloadProjectPath !== expectedProjectPath) {
		issues.push({
			level: "warning",
			code: "project-path-mismatch",
			message: `${file}: payload project.dshPath "${payloadProjectPath}" differs from its drop location "${expectedProjectPath}"; the drop location wins`
		});
	}
	if (projectPath === "") return fail("project-missing", `${file}: project.dshPath is required for a central drop`);
	const records = Array.isArray(raw.records) ? raw.records : null;
	if (records === null) return fail("records-missing", `${file}: records must be an array`);
	if (records.length > MAX_EXTERNAL_RECORDS) {
		issues.push({ level: "warning", code: "record-count", message: `${file}: only the first ${MAX_EXTERNAL_RECORDS} records are considered` });
	}
	const seen = new Set();
	const accepted = [];
	let rejected = 0;
	let sampleTotal = 0;
	for (const record of records.slice(0, MAX_EXTERNAL_RECORDS)) {
		const recordSamples = record !== null && typeof record === "object" && Array.isArray(record.samples) ? record.samples.length : 0;
		if (sampleTotal + recordSamples > MAX_TOTAL_SAMPLES) {
			issues.push({ level: "error", code: "samples-total-limit", message: `${file}: more than ${MAX_TOTAL_SAMPLES} samples overall`, recordId: typeof record?.recordId === "string" ? record.recordId : void 0 });
			rejected += 1;
			continue;
		}
		sampleTotal += recordSamples;
		const result = validateRecord(record, { file, platform, computedAt, now });
		issues.push(...result.issues);
		if (result.record === null) {
			rejected += 1;
			continue;
		}
		if (seen.has(result.record.recordId)) {
			issues.push({ level: "error", code: "duplicate-record", message: `${file}: duplicate recordId ${result.record.recordId}`, recordId: result.record.recordId });
			rejected += 1;
			continue;
		}
		seen.add(result.record.recordId);
		accepted.push(result.record);
	}
	const displayName = typeof raw.platformDisplayName === "string" && raw.platformDisplayName.trim() !== ""
		? raw.platformDisplayName.trim().slice(0, 64)
		: platform;
	return {
		ok: true,
		platform,
		displayName,
		generator: typeof raw.generator === "string" ? raw.generator.slice(0, 120) : "",
		computedAt,
		computedAtRaw: raw.computedAt,
		projectPath,
		title: project !== null && typeof project.title === "string" ? project.title.trim().slice(0, 80) : "",
		platformProjectId: project !== null && typeof project.platformProjectId === "string" ? project.platformProjectId.slice(0, 200) : "",
		records: accepted,
		rejected,
		issues
	};
}

/**
 * Validate one record. Rejections are `record: null` plus error issues;
 * accepted records are normalized, with the tariff split derived from samples
 * whenever samples are present.
 */
function validateRecord(raw, context) {
	const { file, platform, computedAt, now } = context;
	const issues = [];
	const recordId = raw !== null && typeof raw === "object" && typeof raw.recordId === "string" ? raw.recordId.trim() : "";
	const reject = (code, message) => {
		issues.push({ level: "error", code, message, recordId: recordId || void 0 });
		return { record: null, issues };
	};
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return reject("record-not-object", `${file}: record is not an object`);
	if (!DAY_KEY_RE.test(recordId)) return reject("record-id", `${file}: recordId must be YYYY-MM-DD`);
	const periodStart = parseInstant(raw.periodStart);
	const periodEnd = parseInstant(raw.periodEnd);
	if (periodStart === null || periodEnd === null) return reject("period", `${file} ${recordId}: periodStart/periodEnd must be ISO instants with a zone offset`);
	if (periodEnd <= periodStart) return reject("period-order", `${file} ${recordId}: periodEnd must be after periodStart`);
	if (raw.periodStart.slice(0, 10) !== recordId) return reject("period-record-mismatch", `${file} ${recordId}: periodStart date differs from recordId`);
	const tokens = raw.tokens !== null && typeof raw.tokens === "object" ? bucketsOf(raw.tokens, issues, recordId) : null;
	if (tokens === null) return reject("tokens-missing", `${file} ${recordId}: tokens is required`);
	const totalTokens = totalOf(tokens);
	// Tariff split: samples (recomputed with the DSH calendar) win over a
	// platform-reported split; the platform split is only validated/compared.
	const samples = Array.isArray(raw.samples) && raw.samples.length > 0 ? raw.samples : null;
	let peakTokens = null;
	let idleTokens = null;
	let tariffSource = "none";
	let tariffBuckets = null;
	if (samples !== null) {
		if (samples.length > MAX_SAMPLES_PER_RECORD) return reject("samples-count", `${file} ${recordId}: at most ${MAX_SAMPLES_PER_RECORD} samples per record`);
		const derived = splitFromSamples(samples, recordId);
		issues.push(...derived.issues);
		if (derived.issues.some((issue) => issue.level === "error")) return reject("samples-invalid", `${file} ${recordId}: invalid samples`);
		if (derived.total !== totalTokens) {
			return reject("samples-token-mismatch", `${file} ${recordId}: samples sum ${derived.total} != tokens sum ${totalTokens}`);
		}
		peakTokens = derived.peak;
		idleTokens = derived.idle;
		tariffSource = "samples";
		tariffBuckets = { peak: derived.peakBuckets, idle: derived.idleBuckets };
	}
	const reportedPeak = countOf(raw.peakTokens);
	const reportedIdle = countOf(raw.idleTokens);
	if (reportedPeak !== null || reportedIdle !== null) {
		const peak = reportedPeak ?? 0;
		const idle = reportedIdle ?? 0;
		if (peak + idle !== totalTokens) {
			issues.push({
				level: "error",
				code: "split-mismatch",
				message: `${file} ${recordId}: peakTokens+idleTokens=${peak + idle} != tokens sum ${totalTokens}`,
				recordId
			});
			return { record: null, issues };
		}
		if (tariffSource === "none") {
			peakTokens = peak;
			idleTokens = idle;
			tariffSource = "platform";
		} else if (totalTokens > 0) {
			const reportedPercent = (peak / totalTokens) * 100;
			const derivedPercent = (peakTokens / totalTokens) * 100;
			if (Math.abs(reportedPercent - derivedPercent) > SPLIT_DIVERGENCE_PERCENT) {
				issues.push({
					level: "warning",
					code: "split-divergence",
					message: `${file} ${recordId}: platform peak split ${reportedPercent.toFixed(1)}% vs DSH rule ${derivedPercent.toFixed(1)}% (DSH rule wins for tokens)`,
					recordId
				});
			}
		}
	}
	if (tariffSource === "none" && totalTokens > 0) {
		issues.push({ level: "warning", code: "missing-split", message: `${file} ${recordId}: no samples or peak/idle split; peak/idle shown as unknown`, recordId });
	}
	// Amount: platform-true money in CNY. A non-CNY amount stays visible on the
	// source but is excluded from the CNY project total.
	let amount = null;
	let cost = null;
	let unpricedTokens = 0;
	if (raw.amount !== void 0 && raw.amount !== null) {
		if (typeof raw.amount !== "object" || Array.isArray(raw.amount)) {
			issues.push({ level: "error", code: "amount-shape", message: `${file} ${recordId}: amount must be an object`, recordId });
			return { record: null, issues };
		}
		const value = typeof raw.amount.value === "number" && Number.isFinite(raw.amount.value) && raw.amount.value >= 0 ? raw.amount.value : null;
		if (value === null) return reject("amount-value", `${file} ${recordId}: amount.value must be a finite non-negative number`);
		const rawCurrency = typeof raw.amount.currency === "string" ? raw.amount.currency.trim().toUpperCase() : "";
		if (rawCurrency !== "" && !CURRENCY_RE.test(rawCurrency)) {
			issues.push({ level: "warning", code: "currency-invalid", message: `${file} ${recordId}: currency must be a 3-8 letter code; amount excluded from the CNY total`, recordId });
		}
		const currency = CURRENCY_RE.test(rawCurrency) ? rawCurrency : "UNKNOWN";
		const amountPeak = typeof raw.amount.peak === "number" && Number.isFinite(raw.amount.peak) ? raw.amount.peak : null;
		const amountIdle = typeof raw.amount.idle === "number" && Number.isFinite(raw.amount.idle) ? raw.amount.idle : null;
		if (amountPeak !== null && amountIdle !== null && Math.abs(amountPeak + amountIdle - value) > AMOUNT_TOLERANCE) {
			issues.push({ level: "warning", code: "amount-split-mismatch", message: `${file} ${recordId}: amount.peak+idle differs from amount.value`, recordId });
		}
		amount = {
			value,
			currency,
			peak: amountPeak,
			idle: amountIdle,
			basis: typeof raw.amount.basis === "string" ? raw.amount.basis.slice(0, 120) : ""
		};
		if (currency === "CNY") cost = value;
		else {
			unpricedTokens = totalTokens;
			issues.push({ level: "warning", code: "currency-unsupported", message: `${file} ${recordId}: ${currency} amount is excluded from the CNY total`, recordId });
		}
		// A platform amount is money-weighted while token percentages are not
		// (cache reads dominate tokens but are cheap), so the two percentages are
		// NOT comparable. The meaningful cross-check is money vs money: re-price
		// the sample workload with the DSH price list when the platform's basis
		// claims the DeepSeek-official list, and only warn when the totals differ.
		if (tariffSource === "samples" && tariffBuckets !== null && amount !== null) {
			const priced = pricedModelFromBasis(amount.basis);
			if (priced !== null) {
				const asRates = (buckets) => ({
					inputTokens: buckets.input,
					outputTokens: buckets.output,
					cacheReadTokens: buckets.cacheRead,
					cacheWriteTokens: buckets.cacheWrite
				});
				const dshEstimate = estimate(asRates(tariffBuckets.peak), priced.price.peak) + estimate(asRates(tariffBuckets.idle), priced.price.idle);
				const tolerance = Math.max(0.05, amount.value * 0.03);
				if (Math.abs(dshEstimate - amount.value) > tolerance) {
					issues.push({
						level: "warning",
						code: "amount-basis-divergence",
						message: `${file} ${recordId}: platform amount ${amount.value} does not match DSH re-priced estimate ${dshEstimate.toFixed(2)} (${amount.basis}); the platform amount is kept`,
						recordId
					});
				}
			}
		}
	} else {
		unpricedTokens = totalTokens;
		issues.push({ level: "warning", code: "missing-amount", message: `${file} ${recordId}: no amount; counted as unpriced tokens`, recordId });
	}
	const models = Array.isArray(raw.models)
		? raw.models.filter((model) => model !== null && typeof model === "object" && typeof model.name === "string").slice(0, 40).map((model) => {
			const modelBuckets = bucketsOf(model.tokens ?? model, [], recordId) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
			return {
				name: model.name.slice(0, 120),
				tokens: modelBuckets,
				peakTokens: countOf(model.peakTokens),
				idleTokens: countOf(model.idleTokens)
			};
		})
		: [];
	if (computedAt > now + 10 * 60 * 1000) {
		issues.push({ level: "warning", code: "computed-at-future", message: `${file}: computedAt is in the future`, recordId });
	}
	return {
		record: {
			platform,
			recordId,
			periodStart,
			periodEnd,
			tokens,
			totalTokens,
			peakTokens,
			idleTokens,
			tariffSource,
			amount,
			cost,
			unpricedTokens,
			models,
			note: typeof raw.note === "string" ? raw.note.slice(0, 500) : ""
		},
		issues
	};
}

/** Read + parse one file behind a (mtime, size) cache. */
async function readJsonFile(file) {
	const info = await stat(file);
	if (info.size > MAX_EXTERNAL_FILE_BYTES) {
		throw Object.assign(new Error(`file exceeds ${MAX_EXTERNAL_FILE_BYTES} bytes`), { code: "file-too-large" });
	}
	const cached = fileCache.get(file);
	if (cached !== void 0 && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached.value;
	let value;
	try {
		value = JSON.parse(await readFile(file, "utf8"));
	} catch (error) {
		fileCache.set(file, { mtimeMs: info.mtimeMs, size: info.size, value: { __parseError: String(error) } });
		throw error;
	}
	fileCache.set(file, { mtimeMs: info.mtimeMs, size: info.size, value });
	return value;
}

/**
 * List candidate JSON files below one root (one nesting level for central).
 * The root itself must be a real directory — a symlinked drop directory is
 * refused so a planted link cannot pull files from outside the watched area.
 * Unreadable subdirectories degrade to a warning instead of dropping the
 * whole root.
 * @returns `{ files, issues }`.
 */
async function listFiles(root) {
	const files = [];
	const issues = [];
	let info;
	try {
		info = await lstat(root.dir);
	} catch (error) {
		if (error?.code === "ENOENT") return { files, issues };
		issues.push({ level: "warning", code: "root-unreadable", message: `${root.dir}: ${String(error)}` });
		return { files, issues };
	}
	if (info.isSymbolicLink() || !info.isDirectory()) {
		issues.push({ level: "warning", code: "root-not-directory", message: `${root.dir}: drop root must be a real directory (symlinks are refused)` });
		return { files, issues };
	}
	const readOne = async (dir, depth) => {
		if (files.length >= MAX_FILES_PER_ROOT) return;
		let entries;
		try {
			entries = await readdir(dir, { withFileTypes: true });
		} catch (error) {
			if (error?.code === "ENOENT") return;
			issues.push({ level: "warning", code: "directory-unreadable", message: `${dir}: ${String(error)}` });
			return;
		}
		for (const entry of entries) {
			if (files.length >= MAX_FILES_PER_ROOT) return;
			if (entry.isFile()) {
				const name = entry.name;
				if (!name.endsWith(".json") || name.startsWith(".")) continue;
				files.push(join(dir, name));
			} else if (depth === 0 && root.kind === "central" && entry.isDirectory()) {
				await readOne(join(dir, entry.name), depth + 1);
			}
		}
	};
	await readOne(root.dir, 0);
	return { files, issues };
}

/**
 * Discover, validate, and merge every external source.
 *
 * @param roots - from {@link externalRoots}.
 * @param options - `{ now }`.
 * @returns `{ sources, projects, issues, scannedAt }`:
 *   `projects` maps project path → Map(`${platform}\u0000${recordId}`, record)
 *   with last-writer (newest computedAt) wins.
 */
export async function scanExternalSources(roots, options = {}) {
	const now = Number.isFinite(options.now) ? options.now : Date.now();
	const sources = [];
	const projects = new Map();
	const issues = [];
	for (const root of roots) {
		const listed = await listFiles(root);
		issues.push(...listed.issues);
		const files = listed.files;
		for (const file of files) {
			const source = {
				id: `${root.kind}:${file}`,
				file,
				rootKind: root.kind,
				platform: null,
				platformDisplayName: null,
				projectPath: null,
				computedAt: null,
				ageMs: null,
				stale: false,
				expired: false,
				status: "ok",
				fileBytes: 0,
				recordCount: 0,
				rejectedRecords: 0,
				tokens: 0,
				cost: 0,
				costKnown: false,
				currency: "CNY",
				warnings: [],
				issues: []
			};
			try {
				const info = await stat(file);
				source.fileBytes = info.size;
				source.fileMtimeMs = info.mtimeMs;
				const raw = await readJsonFile(file);
				if (raw !== null && typeof raw === "object" && typeof raw.__parseError === "string") throw new Error(raw.__parseError);
				const result = validateExternalPayload(raw, { file, expectedProjectPath: root.expectedProjectPath ?? null, now });
				source.platform = result.platform;
				source.platformDisplayName = result.displayName;
				source.generator = result.generator;
				source.projectPath = result.projectPath;
				source.projectTitle = result.title;
				source.computedAt = result.computedAt;
				source.computedAtRaw = result.computedAtRaw;
				source.recordCount = result.records.length;
				source.rejectedRecords = result.rejected;
				source.issues = result.issues;
				if (!result.ok) {
					source.status = "invalid";
					sources.push(source);
					continue;
				}
				const filename = basename(file, ".json");
				if (filename !== result.platform) {
					source.issues.push({ level: "warning", code: "filename-platform-mismatch", message: `${file}: filename "${filename}" differs from platform "${result.platform}"` });
				}
				source.ageMs = now - result.computedAt;
				source.stale = source.ageMs > EXTERNAL_STALE_MS;
				source.expired = source.ageMs > EXTERNAL_EXPIRED_MS;
				if (source.stale) {
					source.issues.push({
						level: source.expired ? "error" : "warning",
						code: "source-stale",
						message: `${file}: last computedAt is ${Math.round(source.ageMs / 60000)} min ago`
					});
				}
				for (const record of result.records) {
					let project = projects.get(result.projectPath);
					if (project === void 0) {
						project = new Map();
						projects.set(result.projectPath, project);
					}
					const key = `${record.platform}\u0000${record.recordId}`;
					const existing = project.get(key);
					if (existing !== void 0 && existing.computedAt > result.computedAt) {
						source.issues.push({ level: "info", code: "record-overridden", message: `${file}: ${record.recordId} superseded by a newer file`, recordId: record.recordId });
						continue;
					}
					project.set(key, { ...record, computedAt: result.computedAt, computedAtRaw: result.computedAtRaw, file });
					source.tokens += record.totalTokens;
					if (record.cost !== null) {
						source.cost += record.cost;
						source.costKnown = true;
					}
				}
				source.warnings = source.issues.slice(0, 40);
			} catch (error) {
				source.status = "invalid";
				source.error = error instanceof Error ? error.message : String(error);
				source.issues = [{ level: "error", code: "file-unreadable", message: `${file}: ${source.error}` }];
			}
			sources.push(source);
		}
	}
	for (const source of sources) source.warnings = (source.issues ?? []).slice(0, 40);
	return { sources, projects, issues, scannedAt: now };
}

/** One record's tokens/cost, used by the project aggregation. */
function emptyExternalTotals() {
	return {
		tokens: 0,
		peakTokens: 0,
		idleTokens: 0,
		splitKnown: false,
		cost: 0,
		costKnown: false,
		unpricedTokens: 0,
		recordCount: 0
	};
}

/** Add one external record into a totals box. */
function addRecord(totals, record) {
	totals.tokens += record.totalTokens;
	if (record.peakTokens !== null && record.idleTokens !== null) {
		totals.peakTokens += record.peakTokens;
		totals.idleTokens += record.idleTokens;
		totals.splitKnown = true;
	}
	if (record.cost !== null) {
		totals.cost += record.cost;
		totals.costKnown = true;
	} else {
		totals.unpricedTokens += record.totalTokens;
	}
	totals.recordCount += 1;
	return totals;
}

/**
 * Aggregate one project's records over an arbitrary day predicate.
 * @param records - normalized records of the project (Map values).
 * @param predicate - `(record) => boolean`.
 * @returns totals box.
 */
export function sumExternalRecords(records, predicate) {
	const totals = emptyExternalTotals();
	for (const record of records) {
		if (predicate(record)) addRecord(totals, record);
	}
	return totals;
}

/** Expose the totals-box factory for the project aggregation. */
export { emptyExternalTotals, addRecord as addExternalRecord };

/**
 * Per-platform view of one project's records: tokens/cost/freshness per
 * platform, so the panel can show "原生 / CodeBuddy / …" layers.
 */
export function platformBreakdown(records, sources) {
	const byPlatform = new Map();
	for (const record of records) {
		let entry = byPlatform.get(record.platform);
		if (entry === void 0) {
			entry = { platform: record.platform, displayName: record.platform, tokens: 0, cost: 0, costKnown: false, recordCount: 0, latestComputedAt: null };
			byPlatform.set(record.platform, entry);
		}
		entry.tokens += record.totalTokens;
		entry.recordCount += 1;
		if (record.cost !== null) {
			entry.cost += record.cost;
			entry.costKnown = true;
		}
		if (entry.latestComputedAt === null || record.computedAt > entry.latestComputedAt) entry.latestComputedAt = record.computedAt;
	}
	for (const source of sources) {
		if (source.platform === null) continue;
		const entry = byPlatform.get(source.platform);
		if (entry === void 0) continue;
		entry.displayName = source.platformDisplayName ?? entry.platform;
		entry.file = source.file;
		entry.stale = source.stale;
		entry.expired = source.expired;
		entry.warnings = source.warnings ?? [];
	}
	return [...byPlatform.values()].sort((a, b) => b.tokens - a.tokens);
}

/** Normalize a record key for debugging/tests. */
export function recordKey(record) {
	return `${record.platform}\u0000${record.recordId}`;
}
