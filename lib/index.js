/**
 * dsh-usage-stats — server half.
 *
 * Registers five read-only, loopback-only endpoints on the web server:
 *   GET /api/usage-stats/usage         — per-day token usage across every session
 *   GET /api/usage-stats/providers     — configured providers + balance schemes
 *   GET /api/usage-stats/balance       — balance for one provider (?provider=<id>)
 *   GET /api/usage-stats/subscriptions — OpenCode Go + Z.ai quota windows
 *   GET /api/usage-stats/account       — unified account snapshot for one provider
 *   GET /api/usage-stats/accounts      — every connected CodeBuddy + Trae account
 *
 * Provider configuration is read straight from the harness settings
 * (`llm-deepseek` for the official DeepSeek route, `llm-pi-ai` for every
 * configured pi-ai provider profile), and each provider's API key is resolved
 * through the credentials seam at request time — nothing is stored by this
 * plugin.
 *
 * The endpoints live under the `/api` prefix as exact routes, so they win
 * over the connection plugin's `/api` prefix handler; each handler applies
 * its own peer-socket loopback fence (the exact routes bypass the RPC trust
 * fence); Host is checked only as an additional defense.
 *
 * Usage aggregation is INCREMENTAL: per-session fold state (day/model
 * buckets plus the last usage sample) is cached in memory and persisted to
 * `$DSH_HOME/storages/usage-stats-cache.json`. On each request only the
 * events added since the last fold are processed — live sessions fold their
 * in-memory tail, while persisted sessions use the storage backend's opaque
 * revision when available. Steady-state cost stays O(new events) no matter
 * how large the logs grow.
 *
 * @module dsh-usage-stats
 */

import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { applyUsageDelta, createUsageState, mergeInto, renderUsage, totalTokens, zeroBuckets } from "./usage.js";
import { ACCOUNT_REFRESH_MS, createAccountService, validateAccountConfig } from "./accounts.js";
import { collectProjectSnapshot } from "./projects.js";
import { createAccountOverview, switchActiveAccount } from "./codebuddy-accounts.js";

/** Stable Cordis plugin name. */
const name = "usage-stats";

/** Services required before this plugin activates. */
const inject = ["webServer", "credentials", "sessions", "sessionPersistence", "settings", "llm"];

const USAGE_PATH = "/api/usage-stats/usage";
const PROVIDERS_PATH = "/api/usage-stats/providers";
const BALANCE_PATH = "/api/usage-stats/balance";
const SUBSCRIPTIONS_PATH = "/api/usage-stats/subscriptions";
const PROJECTS_PATH = "/api/usage-stats/projects";
const ACCOUNT_PATH = "/api/usage-stats/account";
const ACCOUNTS_PATH = "/api/usage-stats/accounts";
const SWITCH_ACCOUNT_PATH = "/api/usage-stats/switch-account";
const UPSTREAM_TIMEOUT_MS = 15000;
const CACHE_VERSION = 4;

/** Default DeepSeek connection facts when the settings namespace is absent. */
const DEEPSEEK_DEFAULTS = {
	apiKeyEnv: "DEEPSEEK_API_KEY",
	baseURL: "https://api.deepseek.com"
};

/** Write a JSON response. */
function json(res, status, value) {
	const body = JSON.stringify(value);
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-cache"
	});
	res.end(body);
}

/**
 * Loopback fence, primary on the PEER SOCKET address (not the
 * client-controllable Host header): the request must come from a loopback
 * interface. IPv4-mapped IPv6 (`::ffff:127.0.0.1`) is normalized. The Host
 * header is kept as an additional check, never as the deciding one.
 */
function isLoopbackAddress(address) {
	if (typeof address !== "string") return false;
	const a = address.toLowerCase();
	if (a === "::1") return true;
	const ipv4 = a.startsWith("::ffff:") ? a.slice(7) : a;
	const octets = ipv4.split(".");
	return octets.length === 4 && octets[0] === "127" && octets.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

/** Parse a Host header without breaking bracketed or bare IPv6 literals. */
function hostNameOf(value) {
	if (typeof value !== "string") return null;
	const host = value.trim().toLowerCase();
	if (host.startsWith("[")) {
		const close = host.indexOf("]");
		if (close <= 1) return null;
		const suffix = host.slice(close + 1);
		if (suffix !== "" && !/^:\d+$/.test(suffix)) return null;
		return host.slice(1, close);
	}
	const firstColon = host.indexOf(":");
	const lastColon = host.lastIndexOf(":");
	if (firstColon !== lastColon) return host;
	if (lastColon === -1) return host.replace(/\.$/, "");
	if (!/^\d+$/.test(host.slice(lastColon + 1))) return null;
	return host.slice(0, lastColon).replace(/\.$/, "");
}

function isLoopbackHostHeader(req) {
	const name = hostNameOf(req.headers.host);
	return name === "localhost" || isLoopbackAddress(name);
}

/**
 * Public Host names allowed to reach the read-only endpoints in addition to
 * loopback access. Defaults to the operator's own domain; extra entries can
 * be appended via USAGE_STATS_ALLOW_HOSTS (comma-separated, case-insensitive).
 * NOTE: the Host header is client-controllable, so this is an operator
 * convenience, not a strong authentication boundary.
 */
function allowedPublicHosts() {
	const env = process.env.USAGE_STATS_ALLOW_HOSTS ?? "";
	const entries = ["dsh.yubingcai.cn", ...env.split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean)];
	return [...new Set(entries)];
}

/**
 * Refuse a caller that is not on this machine.
 *
 * Split from the method rule because the account switch is a POST: every
 * route keeps the peer/Host fence, and only the read routes add "GET only".
 */
function rejectForeignCaller(req, res) {
	if (rejectForeignPeer(req, res)) return true;
	if (req.method !== "GET") {
		res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
		res.end(JSON.stringify({ ok: false, error: "method-not-allowed" }));
		return true;
	}
	return false;
}

/** Loopback peer and Host check, method-agnostic. */
function rejectForeignPeer(req, res) {
	const peer = req.socket?.remoteAddress;
	if (isLoopbackAddress(peer) && isLoopbackHostHeader(req)) return false;
	const host = hostNameOf(req.headers.host);
	if (host !== null && allowedPublicHosts().includes(host)) return false;
	json(res, 403, { ok: false, error: "forbidden" });
	return true;
}

//#region incremental cache
/** The dsh home holding plugin state and credential stores. */
function dshHome() {
	return process.env.DSH_HOME ?? join(homedir(), ".dsh");
}

/** Cache file location under the dsh home. */
function cachePath() {
	return join(dshHome(), "storages", "usage-stats-cache.json");
}

let loadedCache = null;
let loadPromise = null;
let inflight = null;

/** Serialize one session's fold state (Maps → plain objects). */
function serializeSession(state) {
	const days = {};
	for (const [date, entry] of state.days) {
		const models = {};
		for (const [model, split] of entry.models) {
			models[model] = { idle: { ...split.idle }, peak: { ...split.peak } };
		}
		days[date] = { totals: { ...entry.totals }, models };
	}
	return {
		kind: state.kind ?? "persisted",
		consumed: state.consumed ?? 0,
		...(state.revision === void 0 ? {} : { revision: state.revision }),
		...(state.sizeBytes === void 0 ? {} : { sizeBytes: state.sizeBytes }),
		...(state.eventCount === void 0 ? {} : { eventCount: state.eventCount }),
		days,
		lastSample: state.lastSample === null ? null : {
			key: state.lastSample.key,
			day: state.lastSample.day,
			model: state.lastSample.model,
			tariff: state.lastSample.tariff,
			buckets: { ...state.lastSample.buckets }
		},
		currentModel: state.currentModel
	};
}

/** Lenient token-bucket parser for cached state. */
function parseBuckets(raw) {
	const buckets = zeroBuckets();
	if (raw === null || typeof raw !== "object") return buckets;
	for (const key of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"]) {
		if (Number.isFinite(raw[key])) buckets[key] = raw[key];
	}
	return buckets;
}

/** Parse a serialized session entry back into fold state (lenient). */
function parseSession(raw) {
	const state = createUsageState();
	if (raw === null || typeof raw !== "object") return state;
	state.kind = typeof raw.kind === "string" ? raw.kind : "persisted";
	state.consumed = Number.isSafeInteger(raw.consumed) ? raw.consumed : 0;
	if (typeof raw.revision === "string") state.revision = raw.revision;
	if (Number.isSafeInteger(raw.sizeBytes)) state.sizeBytes = raw.sizeBytes;
	if (Number.isSafeInteger(raw.eventCount)) state.eventCount = raw.eventCount;
	if (raw.days !== null && typeof raw.days === "object") {
		for (const [date, entry] of Object.entries(raw.days)) {
			if (entry === null || typeof entry !== "object") continue;
			const target = { totals: zeroBuckets(), models: new Map() };
			target.totals = parseBuckets(entry.totals);
			if (entry.models !== null && typeof entry.models === "object") {
				for (const [model, split] of Object.entries(entry.models)) {
					if (split === null || typeof split !== "object") continue;
					// Current shape is `{ idle, peak }`; a flat bucket set can only
					// come from a pre-tariff cache and is treated as idle.
					target.models.set(model, split.idle !== void 0 || split.peak !== void 0
						? { idle: parseBuckets(split.idle), peak: parseBuckets(split.peak) }
						: { idle: parseBuckets(split), peak: zeroBuckets() });
				}
			}
			state.days.set(date, target);
		}
	}
	if (raw.lastSample !== null && raw.lastSample !== void 0 && typeof raw.lastSample === "object" && typeof raw.lastSample.key === "string" && typeof raw.lastSample.day === "string") {
		state.lastSample = {
			key: raw.lastSample.key,
			day: raw.lastSample.day,
			model: typeof raw.lastSample.model === "string" ? raw.lastSample.model : "unknown",
			tariff: raw.lastSample.tariff === "peak" ? "peak" : "idle",
			buckets: parseBuckets(raw.lastSample.buckets)
		};
	}
	if (typeof raw.currentModel === "string") state.currentModel = raw.currentModel;
	return state;
}

/** Load the cache once per process; any corruption degrades to a fresh cache. */
async function loadCache() {
	if (loadedCache !== null) return loadedCache;
	loadPromise ??= (async () => {
		const fresh = { version: CACHE_VERSION, sessions: {} };
		try {
			const raw = await readFile(cachePath(), "utf8");
			const parsed = JSON.parse(raw);
			if (parsed !== null && typeof parsed === "object" && parsed.version === CACHE_VERSION && parsed.sessions !== null && typeof parsed.sessions === "object") {
				const sessions = {};
				for (const [id, entry] of Object.entries(parsed.sessions)) {
					if (typeof id === "string" && id.length > 0) sessions[id] = parseSession(entry);
				}
				return { version: CACHE_VERSION, sessions };
			}
		} catch {
			/* first run or corrupt cache */
		}
		return fresh;
	})();
	loadedCache = await loadPromise;
	return loadedCache;
}

/** Persist the cache atomically (temp + rename); failures are logged, never fatal. */
async function saveCache(ctx, cache) {
	try {
		const path = cachePath();
		await mkdir(dirname(path), { recursive: true });
		const serialized = { version: CACHE_VERSION, sessions: {} };
		for (const [id, state] of Object.entries(cache.sessions)) serialized.sessions[id] = serializeSession(state);
		const tmp = `${path}.tmp`;
		await writeFile(tmp, JSON.stringify(serialized), "utf8");
		await rename(tmp, path);
	} catch (error) {
		ctx.logger.warn(`usage-stats: saving usage cache failed: ${String(error)}`);
	}
}

/**
 * One aggregation at a time: each request runs after the previous one settles,
 * so a projects run (which needs session attribution) never races a plain
 * usage run on the same fold cache. Folding is incremental, so serializing is
 * cheap.
 */
let aggregationTail = Promise.resolve();
function withLock(run) {
	const result = aggregationTail.then(run, run);
	aggregationTail = result.then(() => {}, () => {});
	return result;
}

/**
 * Normalize one `sessionPersistence.list()` entry. Older backends return bare
 * session headers; current backends return snapshots `{ header, revision, … }`.
 * Both shapes are reduced to `{ id, header, revision }`.
 */
function normalizePersistenceEntry(entry) {
	if (entry === null || typeof entry !== "object") return null;
	const header = entry.header !== null && typeof entry.header === "object" ? entry.header : entry;
	if (typeof header.id !== "string" || header.id.length === 0) return null;
	return {
		id: header.id,
		header,
		revision: typeof entry.revision === "string" ? entry.revision : void 0,
		sizeBytes: Number.isSafeInteger(entry.sizeBytes) ? entry.sizeBytes : void 0,
		eventCount: Number.isSafeInteger(entry.eventCount) ? entry.eventCount : void 0
	};
}

/** List stored sessions across sessionPersistence API generations. */
async function listPersistenceEntries(persistence) {
	let raw = null;
	if (typeof persistence.listSnapshots === "function") {
		try {
			raw = await persistence.listSnapshots();
		} catch {
			raw = null;
		}
	}
	if (raw === null) raw = await persistence.list();
	const entries = Array.isArray(raw) ? raw.map(normalizePersistenceEntry).filter(Boolean) : [];
	return entries;
}

/**
 * Read one stored session's events after `fromSeq` across backend API
 * generations: `readFrom(id, seq)` on older backends, `open(id, "read")` +
 * `handle.read(seq)` on current ones. Both return events in seq order.
 */
async function readPersistenceEvents(persistence, id, fromSeq) {
	if (typeof persistence.readFrom === "function") {
		const { events } = await persistence.readFrom(id, fromSeq);
		return events;
	}
	if (typeof persistence.open === "function") {
		const handle = await persistence.open(id, "read");
		try {
			const { events } = await handle.read(fromSeq);
			return events;
		} finally {
			try {
				await handle.close();
			} catch {
				/* read handle close is best-effort */
			}
		}
	}
	throw new Error("sessionPersistence exposes neither readFrom() nor open()");
}
//#endregion

/**
 * Collect per-day usage across live and persisted sessions, incrementally.
 *
 * Live sessions: fold only the in-memory events added since the last fold.
 * Persisted sessions: skipped when the backend's opaque revision is
 * unchanged (`sessionPersistence.listSnapshots`, falling back to always
 * reading the delta); when the revision changes, the new events are verified
 * to be contiguous with the last folded seq — a gap or an empty delta means
 * the log was truncated/rewritten, so the session is refolded from scratch.
 * Sessions that vanished are dropped, and a session switching between
 * live/persisted is refolded from scratch to stay exact.
 */
export async function collectUsage(ctx, deps = {}) {
	return withLock(async () => {
		const cache = await loadCache();
		const live = ctx.get("sessions");
		const attached = new Set();
		const headers = new Map();
		if (live !== void 0) {
			for (const session of live.list()) {
				attached.add(session.id);
				if (session.header !== void 0 && session.header !== null) headers.set(session.id, session.header);
				const state = cache.sessions[session.id] ?? createUsageState();
				if (state.kind !== "live") {
					// Live/persisted transition: refold the whole in-memory log.
					state.days = new Map();
					state.lastSample = null;
					state.currentModel = null;
					state.consumed = 0;
				}
				const events = session.snapshotEvents();
				const count = events.length;
				if ((state.consumed ?? 0) < count) {
					applyUsageDelta(state, events.slice(state.consumed ?? 0));
					state.consumed = count;
				}
				state.kind = "live";
				cache.sessions[session.id] = state;
			}
		}
		const persistence = ctx.get("sessionPersistence");
		const persistedIds = new Set();
		if (persistence !== void 0) {
			// Listing carries each stored session's header + a change token, so an
			// unchanged log is skipped without touching the event data. The
			// backend revision is preferred when it is stable; the artifact size
			// (and event count when cheaply available) is a safe fallback because
			// a log is append-only.
			const entries = await listPersistenceEntries(persistence);
			for (const entry of entries) {
				persistedIds.add(entry.id);
				if (attached.has(entry.id)) continue;
				headers.set(entry.id, entry.header);
				const state = cache.sessions[entry.id] ?? createUsageState();
				const revision = entry.revision;
				const changed = state.kind !== "persisted"
					|| (entry.sizeBytes !== void 0 && entry.sizeBytes !== state.sizeBytes)
					|| (entry.eventCount !== void 0 && entry.eventCount !== state.eventCount)
					|| (entry.sizeBytes === void 0 && revision !== void 0 && revision !== state.revision)
					|| (entry.sizeBytes === void 0 && revision === void 0);
				if (changed) {
					try {
						const wasPersisted = state.kind === "persisted";
						const fromSeq = wasPersisted ? state.consumed : 0;
						const events = await readPersistenceEvents(persistence, entry.id, fromSeq);
						if (!wasPersisted) {
							state.days = new Map();
							state.lastSample = null;
							state.currentModel = null;
							state.consumed = 0;
						}
						const fresh = wasPersisted ? events.filter((event) => event.seq > (state.consumed ?? 0)) : events;
						const contiguous = fresh.length === 0 ? state.consumed === 0 : fresh[0].seq === state.consumed + 1;
						if (!contiguous && state.consumed > 0) {
							// Log truncated or rewritten: refold the whole log.
							state.days = new Map();
							state.lastSample = null;
							state.currentModel = null;
							state.consumed = 0;
							const allEvents = await readPersistenceEvents(persistence, entry.id, 0);
							applyUsageDelta(state, allEvents);
							state.consumed = allEvents.length > 0 ? allEvents[allEvents.length - 1].seq : 0;
						} else if (fresh.length > 0) {
							applyUsageDelta(state, fresh);
							state.consumed = fresh[fresh.length - 1].seq;
						}
						state.kind = "persisted";
						if (revision !== void 0) state.revision = revision;
						if (entry.sizeBytes !== void 0) state.sizeBytes = entry.sizeBytes;
						if (entry.eventCount !== void 0) state.eventCount = entry.eventCount;
					} catch (error) {
						ctx.logger.warn(`usage-stats: reading persisted session "${entry.id}" failed: ${String(error)}`);
					}
				}
				cache.sessions[entry.id] = state;
			}
		}
		for (const id of Object.keys(cache.sessions)) {
			if (!attached.has(id) && !persistedIds.has(id)) delete cache.sessions[id];
		}
		const byDay = new Map();
		const groups = deps.groups instanceof Map ? deps.groups : null;
		const attribute = typeof deps.attribute === "function" ? deps.attribute : null;
		for (const [id, state] of Object.entries(cache.sessions)) {
			mergeInto(byDay, state.days);
			if (groups !== null && attribute !== null) {
				let key = null;
				try {
					key = attribute(id, headers.get(id) ?? null);
				} catch {
					key = null;
				}
				if (typeof key === "string" && key.length > 0) {
					let target = groups.get(key);
					if (target === void 0) {
						target = new Map();
						groups.set(key, target);
					}
					mergeInto(target, state.days);
				}
			}
		}
		// Keep the atomic cache write inside the single-flight section. Otherwise
		// overlapping saves can race on the same temporary file.
		await saveCache(ctx, cache);
		return renderUsage(byDay, Date.now());
	});
}

async function handleUsage(ctx, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const result = await collectUsage(ctx);
		json(res, 200, { ok: true, ...result });
	} catch (error) {
		ctx.logger.warn(`usage-stats: usage aggregation failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

/**
 * Enumerate the harness's configured providers: the official DeepSeek route
 * (`llm-deepseek` settings namespace) plus every pi-ai provider profile
 * (`llm-pi-ai` settings namespace). Each entry carries the connection facts
 * (credential ref + base URL) needed to query a balance — no keys here.
 */
async function configuredProviders(ctx) {
	const settings = ctx.get("settings");
	const providers = [];
	const deepseek = settings?.get?.("llm-deepseek");
	if (deepseek !== void 0 && deepseek !== null && typeof deepseek === "object") {
		providers.push({
			id: "deepseek-official",
			displayName: "DeepSeek",
			apiKeyEnv: typeof deepseek.apiKeyEnv === "string" ? deepseek.apiKeyEnv : DEEPSEEK_DEFAULTS.apiKeyEnv,
			baseURL: typeof deepseek.baseURL === "string" ? deepseek.baseURL : DEEPSEEK_DEFAULTS.baseURL
		});
	} else {
		providers.push({
			id: "deepseek-official",
			displayName: "DeepSeek",
			apiKeyEnv: DEEPSEEK_DEFAULTS.apiKeyEnv,
			baseURL: DEEPSEEK_DEFAULTS.baseURL
		});
	}
	const pi = settings?.get?.("llm-pi-ai");
	if (pi !== void 0 && pi !== null && typeof pi === "object" && pi.providers !== void 0 && typeof pi.providers === "object") {
		for (const [route, profile] of Object.entries(pi.providers)) {
			if (profile === null || typeof profile !== "object") continue;
			providers.push({
				id: route,
				displayName: typeof profile.displayName === "string" && profile.displayName.length > 0 ? profile.displayName : route,
				apiKeyEnv: typeof profile.apiKeyEnv === "string" ? profile.apiKeyEnv : void 0,
				baseURL: typeof profile.baseURL === "string" ? profile.baseURL : void 0
			});
		}
	}
	return providers;
}

async function handleProviders(ctx, accounts, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		json(res, 200, { ok: true, providers: await accounts.providerViews() });
	} catch (error) {
		ctx.logger.warn(`usage-stats: providers enumeration failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

async function selectedProviderId(req, accounts) {
	const url = new URL(req.url ?? "/", "http://x");
	const requested = url.searchParams.get("provider");
	if (requested !== null && requested !== "") return requested;
	const providers = await accounts.providerViews();
	return providers.find((entry) => entry.id === "deepseek-official")?.id
		?? providers.find((entry) => entry.configured)?.id
		?? providers[0]?.id
		?? null;
}

/** Unified account endpoint; cached by default, `refresh=1` forces upstream. */
async function handleAccount(ctx, accounts, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const url = new URL(req.url ?? "/", "http://x");
		const providerId = await selectedProviderId(req, accounts);
		const account = providerId === null ? null : await accounts.get(providerId, { force: url.searchParams.get("refresh") === "1" });
		if (account === null) {
			json(res, 200, { ok: false, error: "unknown-provider", message: `provider "${providerId}" is not configured` });
			return;
		}
		json(res, 200, { ok: true, account });
	} catch (error) {
		ctx.logger.warn(`usage-stats: account fetch failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

/**
 * Every connected CodeBuddy and Trae account in one payload.
 *
 * Each CodeBuddy account costs three billing calls and each Trae account one,
 * so the adapter caches the overview for a minute; `?refresh=1` bypasses
 * that cache for the panel's refresh button.
 */
async function handleAccounts(ctx, overview, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const url = new URL(req.url ?? "/", "http://x");
		const data = await overview.get(url.searchParams.get("refresh") === "1", {
			probe: url.searchParams.get("probe") === "1",
			model: url.searchParams.get("model") ?? void 0
		});
		json(res, 200, data);
	} catch (error) {
		ctx.logger.warn(`usage-stats: connected accounts fetch failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

/**
 * Switch the active CodeBuddy account.
 *
 * POST-only and loopback-only (this is the plugin's one write route). The
 * account store is the same document the CodeBuddy provider reads, so the
 * new account applies to the next request of every session, old or new.
 */
async function handleSwitchAccount(ctx, req, res) {
	if (req.method !== "POST") {
		json(res, 405, { ok: false, error: "method-not-allowed" });
		return;
	}
	// Same peer/Host fence as every read route, without its GET-only rule.
	if (rejectForeignPeer(req, res)) return;
	try {
		const body = await readJsonBody(req);
		const id = typeof body?.id === "string" ? body.id : "";
		if (id === "") {
			json(res, 400, { ok: false, error: "invalid-body", message: "expected {\"id\": string}" });
			return;
		}
		const previous = await switchActiveAccount(dshHome(), id);
		json(res, 200, { ok: true, activeId: id, previousId: previous });
	} catch (error) {
		json(res, 400, { ok: false, error: "switch-failed", message: error instanceof Error ? error.message : String(error) });
	}
}

/** Read a bounded JSON request body. */
function readJsonBody(req, limit = 8192) {
	return new Promise((resolve) => {
		let size = 0;
		const chunks = [];
		req.on("data", (chunk) => {
			size += chunk.length;
			if (size > limit) {
				resolve(null);
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => {
			try {
				resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
			} catch {
				resolve(null);
			}
		});
		req.on("error", () => resolve(null));
	});
}

/** Backward-compatible balance route delegated to the account registry. */
async function handleBalance(ctx, accounts, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const providerId = await selectedProviderId(req, accounts);
		const account = providerId === null ? null : await accounts.get(providerId);
		if (account === null) {
			json(res, 200, { ok: false, error: "unknown-provider", message: `provider "${providerId}" is not configured` });
			return;
		}
		if (account.mode !== "balance" || account.status === "unsupported") {
			json(res, 200, {
				ok: false,
				error: "unsupported",
				message: `${account.displayName} has no public balance interface`,
				provider: account.id
			});
			return;
		}
		if (account.status === "not-configured") {
			json(res, 200, {
				ok: false,
				error: "no-credential",
				message: account.missingCredentials?.[0] ?? "api key",
				provider: account.id
			});
			return;
		}
		if (account.balance === null || account.balance === void 0) {
			json(res, 502, { ok: false, error: "failed", message: account.status });
			return;
		}
		json(res, 200, {
			ok: true,
			provider: account.id,
			balance: {
				isAvailable: account.status === "ok" || account.stale === true,
				currency: account.balance.currency,
				total: account.balance.remaining,
				granted: account.balance.breakdown?.granted,
				toppedUp: account.balance.breakdown?.toppedUp
			},
			fetchedAt: account.fetchedAt
		});
	} catch (error) {
		ctx.logger.warn(`usage-stats: balance fetch failed: ${String(error)}`);
		json(res, 502, { ok: false, error: "failed", message: error instanceof Error ? error.message : String(error) });
	}
}

/** Query normalized percentage windows for subscription-style providers. */
async function handleSubscriptions(ctx, accounts, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const subscriptions = (await accounts.subscriptionAccounts()).filter(Boolean).map((account) => (
			account.adapter === "zai-token-plan" ? { ...account, id: "zai" } : account
		));
		json(res, 200, { ok: true, subscriptions, fetchedAt: Date.now() });
	} catch (error) {
		ctx.logger.warn(`usage-stats: subscription usage failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

/** Project-level usage: native DSH sessions grouped by workspace + external stats. */
async function handleProjects(ctx, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const payload = await collectProjectSnapshot(ctx, { collectUsage, now: Date.now() });
		json(res, 200, { ok: true, ...payload });
	} catch (error) {
		ctx.logger.warn(`usage-stats: project aggregation failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

/** Start an immediate refresh and repeat account + local usage refresh every 5 minutes. */
export function startBackgroundRefresh(ctx, accounts, deps = {}) {
	let running = false;
	let stopped = false;
	let active = Promise.resolve();
	const run = async () => {
		if (running || stopped) return;
		running = true;
		active = (async () => {
			const results = await Promise.allSettled([accounts.refreshAll(), collectUsage(ctx)]);
			for (const result of results) if (result.status === "rejected") ctx.logger.warn(`usage-stats: background refresh failed: ${String(result.reason)}`);
		})().finally(() => {
			running = false;
		});
		return active;
	};
	void run();
	const setTimer = deps.setInterval ?? setInterval;
	const clearTimer = deps.clearInterval ?? clearInterval;
	const timer = setTimer(run, deps.intervalMs ?? ACCOUNT_REFRESH_MS);
	timer?.unref?.();
	const stop = async () => {
		stopped = true;
		clearTimer(timer);
		await active;
	};
	stop.refreshNow = async () => {
		await active;
		return run();
	};
	return stop;
}

/**
 * Plugin body: register the five exact routes and start background refresh.
 * @param ctx - plugin context carrying webServer, credentials, sessions, sessionPersistence, settings, and llm.
 */
const Config = {
	"~standard": {
		version: 1,
		vendor: "dsh-usage-stats",
		validate(value) {
			try {
				return { value: validateAccountConfig(value ?? {}) };
			} catch (error) {
				return { issues: [{ message: error instanceof Error ? error.message : String(error) }] };
			}
		}
	}
};

async function apply(ctx, rawConfig = {}, deps = {}) {
	const config = validateAccountConfig(rawConfig);
	const accounts = deps.accounts ?? createAccountService({
		credentials: ctx.get("credentials") ?? ctx.credentials,
		getProviders: () => configuredProviders(ctx),
		config,
		deps: { timeoutMs: UPSTREAM_TIMEOUT_MS }
	});
	// Provider ids come from the async Harness settings service, so this dynamic
	// part of config validation must finish before any routes or timers start.
	await accounts.validate();
	// CodeBuddy / Trae cards read the credential stores the owning plugins
	// keep in the dsh home; `deps.overview` lets tests stub the upstream calls.
	const overview = deps.overview ?? createAccountOverview({ home: dshHome(), timeoutMs: UPSTREAM_TIMEOUT_MS, fetch: deps.fetch });
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: USAGE_PATH,
		handler: (req, res) => handleUsage(ctx, req, res)
	}), "usage-stats: usage route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: PROVIDERS_PATH,
		handler: (req, res) => handleProviders(ctx, accounts, req, res)
	}), "usage-stats: providers route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: ACCOUNT_PATH,
		handler: (req, res) => handleAccount(ctx, accounts, req, res)
	}), "usage-stats: account route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: ACCOUNTS_PATH,
		handler: (req, res) => handleAccounts(ctx, overview, req, res)
	}), "usage-stats: accounts route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: SWITCH_ACCOUNT_PATH,
		handler: (req, res) => handleSwitchAccount(ctx, req, res)
	}), "usage-stats: switch-account route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: BALANCE_PATH,
		handler: (req, res) => handleBalance(ctx, accounts, req, res)
	}), "usage-stats: balance route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: PROJECTS_PATH,
		handler: (req, res) => handleProjects(ctx, req, res)
	}), "usage-stats: projects route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: SUBSCRIPTIONS_PATH,
		handler: (req, res) => handleSubscriptions(ctx, accounts, req, res)
	}), "usage-stats: subscriptions route");
	if (deps.disableBackgroundRefresh !== true) ctx.effect(() => startBackgroundRefresh(ctx, accounts), "usage-stats: background account refresh");
}

export { apply, Config, inject, name, USAGE_PATH, PROVIDERS_PATH, BALANCE_PATH, SUBSCRIPTIONS_PATH, ACCOUNT_PATH, ACCOUNTS_PATH, SWITCH_ACCOUNT_PATH, PROJECTS_PATH, configuredProviders, totalTokens, zeroBuckets, serializeSession, parseSession, handleAccounts };
