/**
 * dsh-usage-stats — project-level aggregation.
 *
 * The panel's 「项目」 view needs native DSH usage grouped by workspace (the
 * project) with external platform records overlaid on top. Native attribution
 * comes from `workspaceRegistry` (workspace → session ids) with a `cwd`
 * fallback for sessions that belong to no workspace; external records come
 * from {@link scanExternalSources}. The two layers stay separate in the wire
 * shape so the UI can label every number with its source and never mixes a
 * double-counted total.
 *
 * @module dsh-usage-stats/projects
 */

import { basename } from "node:path";
import { dayKey, renderUsage } from "./usage.js";
import { tariffAt } from "./pricing.js";
import {
	externalRoots,
	platformBreakdown,
	scanExternalSources,
	sumExternalRecords,
	emptyExternalTotals
} from "./external.js";

/** Attribution key for sessions that carry no workspace and no cwd. */
const UNATTRIBUTED_KEY = "__unattributed__";

/** `YYYY-MM-DD` for `time - offsetDays` (local calendar). */
function dayBefore(now, offsetDays) {
	return dayKey(now - offsetDays * 86400000);
}

/** Current day/month/lookback window keys. */
export function projectWindows(now) {
	return {
		today: dayKey(now),
		month: dayKey(now).slice(0, 7),
		recentStart: dayBefore(now, 13)
	};
}

/**
 * Index the workspace registry for attribution: path lookup plus a
 * session-id → project-path map.
 */
export function workspaceIndex(ctx) {
	const list = [];
	const byPath = new Map();
	const bySession = new Map();
	const registry = ctx.get("workspaceRegistry");
	if (registry !== void 0 && typeof registry.list === "function") {
		for (const workspace of registry.list()) {
			if (workspace === null || typeof workspace !== "object" || typeof workspace.path !== "string") continue;
			const entry = {
				id: typeof workspace.id === "string" ? workspace.id : workspace.path,
				path: workspace.path,
				title: typeof workspace.title === "string" && workspace.title.trim() !== "" ? workspace.title : basename(workspace.path),
				sessionIds: Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []
			};
			list.push(entry);
			byPath.set(entry.path, entry);
			for (const sessionId of entry.sessionIds) bySession.set(sessionId, entry.path);
		}
	}
	return { list, byPath, bySession };
}

/**
 * Project key for one session: its workspace when the registry accounts for
 * it, else the session header's `cwd`, else the unattributed bucket.
 * @returns absolute project path or {@link UNATTRIBUTED_KEY}.
 */
export function projectKeyForSession(sessionId, header, index) {
	const known = index.bySession.get(sessionId);
	if (typeof known === "string") return known;
	const cwd = header !== null && header !== void 0 && typeof header.cwd === "string" ? header.cwd : null;
	if (cwd !== null && cwd.startsWith("/")) return cwd;
	return UNATTRIBUTED_KEY;
}

/** Empty window totals for native usage. */
function emptyNativeWindow() {
	return {
		tokens: 0,
		peakTokens: 0,
		idleTokens: 0,
		splitKnown: false,
		cost: 0,
		costKnown: false,
		costIdle: 0,
		costPeak: 0,
		unpricedTokens: 0,
		days: 0
	};
}

/** Add one rendered native day to a window totals box. */
function addNativeDay(totals, day) {
	totals.tokens += day.tokens ?? 0;
	if (day.peakTokens !== void 0 && day.idleTokens !== void 0 && day.peakTokens + day.idleTokens > 0) {
		totals.peakTokens += day.peakTokens;
		totals.idleTokens += day.idleTokens;
		totals.splitKnown = true;
	}
	totals.unpricedTokens += day.unpricedTokens ?? 0;
	if (typeof day.cost === "number") {
		totals.cost += day.cost;
		totals.costKnown = true;
	}
	totals.costIdle += day.costIdle ?? 0;
	totals.costPeak += day.costPeak ?? 0;
	if ((day.tokens ?? 0) > 0) totals.days += 1;
	return totals;
}

/**
 * Window totals from a rendered native usage payload.
 * @param rendered - `renderUsage()` result or null.
 */
function nativeWindows(rendered, windows) {
	const today = emptyNativeWindow();
	const month = emptyNativeWindow();
	if (rendered === null || !Array.isArray(rendered.days)) return { today, month };
	for (const day of rendered.days) {
		if (day.date === windows.today) addNativeDay(today, day);
		if (day.date.startsWith(windows.month)) addNativeDay(month, day);
	}
	return { today, month };
}

/** Combine native + external totals for one window. */
function combineWindow(native, external) {
	const tokens = native.tokens + external.tokens;
	// A split is only trustworthy when every layer that contributes tokens has
	// one; otherwise a known layer would silently dilute an unknown one and the
	// peak share would look smaller than reality.
	const splitKnown = (native.tokens === 0 || native.splitKnown) && (external.tokens === 0 || external.splitKnown);
	const peakTokens = splitKnown ? native.peakTokens + external.peakTokens : 0;
	const idleTokens = splitKnown ? native.idleTokens + external.idleTokens : 0;
	return {
		tokens,
		peakTokens,
		idleTokens,
		splitKnown,
		cost: native.cost + external.cost,
		// Partial pricing must not look complete: every layer that contributes
		// tokens has to be priced for the combined amount to be exact.
		costKnown: (native.tokens === 0 || native.costKnown) && (external.tokens === 0 || external.costKnown),
		unpricedTokens: native.unpricedTokens + external.unpricedTokens,
		nativeTokens: native.tokens,
		nativeCost: native.cost,
		externalTokens: external.tokens,
		externalCost: external.cost
	};
}

/** Merge the last-14-days series of native + external usage. */
function buildSeries(nativeRendered, externalRecords, windows) {
	const byDate = new Map();
	const get = (date) => {
		let entry = byDate.get(date);
		if (entry === void 0) {
			entry = { date, tokens: 0, cost: 0, costKnown: false, peakTokens: 0, idleTokens: 0, nativeTokens: 0, nativeCost: 0, externalTokens: 0, externalCost: 0 };
			byDate.set(date, entry);
		}
		return entry;
	};
	if (nativeRendered !== null && Array.isArray(nativeRendered.days)) {
		for (const day of nativeRendered.days) {
			if (day.date < windows.recentStart || day.date > windows.today) continue;
			const entry = get(day.date);
			entry.nativeTokens += day.tokens ?? 0;
			entry.nativeCost += day.cost ?? 0;
			if (typeof day.cost === "number") entry.costKnown = true;
			entry.peakTokens += day.peakTokens ?? 0;
			entry.idleTokens += day.idleTokens ?? 0;
			entry.tokens += day.tokens ?? 0;
			entry.cost += day.cost ?? 0;
		}
	}
	for (const record of externalRecords) {
		if (record.recordId < windows.recentStart || record.recordId > windows.today) continue;
		const entry = get(record.recordId);
		entry.externalTokens += record.totalTokens;
		entry.externalCost += record.cost ?? 0;
		if (record.cost !== null) entry.costKnown = true;
		entry.peakTokens += record.peakTokens ?? 0;
		entry.idleTokens += record.idleTokens ?? 0;
		entry.tokens += record.totalTokens;
		entry.cost += record.cost ?? 0;
	}
	return [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** Public source view: drop bulky internals, keep the facts a panel shows. */
function sourceView(source, now) {
	const ageMs = source.computedAt === null ? null : (now ?? Date.now()) - source.computedAt;
	return {
		id: source.id,
		platform: source.platform,
		platformDisplayName: source.platformDisplayName,
		projectPath: source.projectPath,
		projectTitle: source.projectTitle ?? "",
		file: source.file,
		rootKind: source.rootKind,
		computedAt: source.computedAt,
		computedAtRaw: source.computedAtRaw ?? "",
		ageMs,
		stale: source.stale === true || (ageMs !== null && ageMs > 30 * 60 * 1000),
		expired: source.expired === true || (ageMs !== null && ageMs > 24 * 60 * 60 * 1000),
		status: source.status,
		fileBytes: source.fileBytes,
		recordCount: source.recordCount,
		rejectedRecords: source.rejectedRecords,
		tokens: source.tokens,
		cost: source.cost,
		costKnown: source.costKnown,
		currency: source.currency,
		warnings: (source.issues ?? source.warnings ?? []).slice(0, 8),
		warningCount: (source.issues ?? source.warnings ?? []).length,
		error: source.error
	};
}

/** Combined totals across every project. */
function sumProjects(projects, key) {
	const totals = { tokens: 0, cost: 0, costKnown: false, peakTokens: 0, idleTokens: 0, splitKnown: false, unpricedTokens: 0 };
	for (const project of projects) {
		const window = project[key];
		totals.tokens += window.tokens;
		totals.cost += window.cost;
		if (window.tokens > 0) totals.costKnown = totals.costKnown && window.costKnown;
		totals.peakTokens += window.peakTokens;
		totals.idleTokens += window.idleTokens;
		totals.splitKnown = totals.splitKnown || window.splitKnown;
		totals.unpricedTokens += window.unpricedTokens;
	}
	return totals;
}

/**
 * Build the project snapshot consumed by `GET /api/usage-stats/projects`.
 *
 * @param ctx - plugin context (needs workspaceRegistry access).
 * @param deps - `{ collectUsage, now }`; `collectUsage` is injected by the
 *   server half to avoid a module cycle.
 */
export async function collectProjectSnapshot(ctx, deps) {
	const now = Number.isFinite(deps?.now) ? deps.now : Date.now();
	const windows = projectWindows(now);
	const index = workspaceIndex(ctx);
	const groups = new Map();
	const usage = await deps.collectUsage(ctx, {
		groups,
		attribute: (sessionId, header) => projectKeyForSession(sessionId, header, index)
	});
	const scan = await scanExternalSources(externalRoots(index.list.map((workspace) => workspace.path)), { now });
	const projects = [];
	const paths = new Set([...groups.keys(), ...scan.projects.keys()]);
	for (const path of paths) {
		const workspace = index.byPath.get(path) ?? null;
		const unattributed = path === UNATTRIBUTED_KEY;
		const nativeDays = groups.get(path) ?? null;
		const rendered = nativeDays === null ? null : renderUsage(nativeDays, now);
		const native = nativeWindows(rendered, windows);
		const recordMap = scan.projects.get(path) ?? null;
		const records = recordMap === null ? [] : [...recordMap.values()];
		const sources = scan.sources.filter((source) => source.projectPath === path);
		const external = {
			today: sumExternalRecords(records, (record) => record.recordId === windows.today),
			month: sumExternalRecords(records, (record) => record.recordId.startsWith(windows.month)),
			recent: sumExternalRecords(records, (record) => record.recordId >= windows.recentStart && record.recordId <= windows.today)
		};
		const totalExternal = emptyExternalTotals();
		for (const record of records) {
			totalExternal.tokens += record.totalTokens;
			if (record.cost !== null) {
				totalExternal.cost += record.cost;
				totalExternal.costKnown = true;
			} else {
				totalExternal.unpricedTokens += record.totalTokens;
			}
			if (record.peakTokens !== null && record.idleTokens !== null) {
				totalExternal.peakTokens += record.peakTokens;
				totalExternal.idleTokens += record.idleTokens;
				totalExternal.splitKnown = true;
			}
			totalExternal.recordCount += 1;
		}
		projects.push({
			key: path,
			path: unattributed ? "" : path,
			title: unattributed ? "未归类" : workspace !== null ? workspace.title : basename(path),
			kind: unattributed ? "unattributed" : workspace !== null ? "workspace" : "directory",
			today: combineWindow(native.today, external.today),
			month: combineWindow(native.month, external.month),
			total: combineWindow(
				{ tokens: rendered?.total?.tokens ?? 0, peakTokens: 0, idleTokens: 0, splitKnown: false, cost: rendered?.total?.cost ?? 0, costKnown: (rendered?.total?.cost ?? null) !== null, unpricedTokens: rendered?.total?.unpricedTokens ?? 0 },
				totalExternal
			),
			native: {
				today: native.today,
				month: native.month,
				allTimeTokens: rendered?.total?.tokens ?? 0,
				allTimeCost: rendered?.total?.cost ?? null
			},
			external,
			sources: platformBreakdown(records.filter((record) => record.recordId.startsWith(windows.month)), sources),
			series: buildSeries(rendered, records, windows),
			lastExternalAt: sources.reduce((latest, source) => (source.computedAt !== null && (latest === null || source.computedAt > latest) ? source.computedAt : latest), null),
			hasExternal: records.length > 0
		});
	}
	projects.sort((a, b) => {
		const costDiff = b.month.cost - a.month.cost;
		if (Math.abs(costDiff) > 0.001) return costDiff;
		const tokenDiff = b.month.tokens - a.month.tokens;
		if (tokenDiff !== 0) return tokenDiff;
		return a.title < b.title ? -1 : 1;
	});
	return {
		currency: "CNY",
		updatedAt: now,
		today: windows.today,
		month: windows.month,
		recentStart: windows.recentStart,
		tariffNow: usage?.tariffNow ?? tariffAt(now),
		totals: {
			today: sumProjects(projects, "today"),
			month: sumProjects(projects, "month")
		},
		projects,
		sources: scan.sources.map((source) => sourceView(source, now)),
		warnings: scan.issues,
		externalRecordCount: scan.projects.size === 0 ? 0 : [...scan.projects.values()].reduce((sum, map) => sum + map.size, 0)
	};
}

export { UNATTRIBUTED_KEY };
