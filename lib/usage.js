/**
 * dsh-usage-stats — pure per-day, per-model token-usage aggregation over
 * session event logs. Kept free of cordis imports so it can be unit-tested
 * and validated against real logs outside the running harness.
 *
 * Aggregation semantics mirror `dsh-token-meter`'s `tokenUsage` projection:
 * a usage sample rides an `assistant/chunk` (`data.chunk.type === "usage"`)
 * or an `assistant/message` (`data.usage`); a repeated sample for the same
 * (turn, step) REPLACES the earlier value instead of double counting it, and
 * the replacement is re-attributed to the day of the later event.
 *
 * Each sample is additionally attributed to the model that produced it:
 * `assistant/message` carries `data.message.source.model`; usage chunks fall
 * back to the last `request/header` `data.header.config.model`; samples with
 * no model information land in the `unknown` bucket.
 *
 * Samples are ALSO split by the DeepSeek tariff window in force at the
 * sample's own `time` (peak / idle, see `pricing.js`), because the platform
 * bills those windows at different rates. The fold keeps one bucket pair per
 * (day, model); `renderUsage` turns the split into a CNY estimate using the
 * current price list, so a price change never requires refolding the logs.
 *
 * @module dsh-usage-stats/usage
 */

import { PRICING_CURRENCY, estimate, priceFor, tariffAt } from "./pricing.js";

/** Local-calendar `YYYY-MM-DD` key for a millisecond epoch. */
export function dayKey(timeMs) {
	const date = new Date(timeMs);
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${date.getFullYear()}-${month}-${day}`;
}

/** Empty token bucket. */
export function zeroBuckets() {
	return {
		inputTokens: 0,
		outputTokens: 0,
		cacheReadTokens: 0,
		cacheWriteTokens: 0
	};
}

/** Provider usage → buckets (missing cache fields are absent in some reports). */
export function bucketsOf(usage) {
	if (usage === null || usage === void 0 || typeof usage !== "object") return zeroBuckets();
	return {
		inputTokens: usage.inputTokens ?? 0,
		outputTokens: usage.outputTokens ?? 0,
		cacheReadTokens: usage.cacheReadTokens ?? 0,
		cacheWriteTokens: usage.cacheWriteTokens ?? 0
	};
}

/** Total tokens across all buckets. */
export function totalTokens(buckets) {
	return buckets.inputTokens + buckets.outputTokens + buckets.cacheReadTokens + buckets.cacheWriteTokens;
}

/**
 * Prompt-side cache hit rate in percent (0–100, one decimal), or null when
 * no prompt tokens were reported at all. Hits over the whole prompt side:
 * cacheRead / (input + cacheRead + cacheWrite).
 */
export function cacheHitRate(buckets) {
	const input = buckets.inputTokens ?? 0;
	const cacheRead = buckets.cacheReadTokens ?? 0;
	const cacheWrite = buckets.cacheWriteTokens ?? 0;
	const promptTokens = input + cacheRead + cacheWrite;
	if (promptTokens <= 0) return null;
	return Math.round((cacheRead / promptTokens) * 1000) / 10;
}

function addInto(target, source) {
	target.inputTokens += source.inputTokens;
	target.outputTokens += source.outputTokens;
	target.cacheReadTokens += source.cacheReadTokens;
	target.cacheWriteTokens += source.cacheWriteTokens;
	return target;
}

function subtractFrom(target, source) {
	target.inputTokens -= source.inputTokens;
	target.outputTokens -= source.outputTokens;
	target.cacheReadTokens -= source.cacheReadTokens;
	target.cacheWriteTokens -= source.cacheWriteTokens;
	return target;
}

/** Extract the usage sample an event carries, if any. */
function sampleOf(event) {
	if (event.type === "assistant/chunk" && event.data?.chunk?.type === "usage") {
		return {
			key: `${event.data.turn}:${event.data.step}`,
			usage: event.data.chunk.usage
		};
	}
	if (event.type === "assistant/message" && event.data?.usage !== void 0) {
		return {
			key: `${event.data.turn}:${event.data.step}`,
			usage: event.data.usage
		};
	}
	return void 0;
}

/**
 * The `provider/model` attribution key of a usage sample: the exact provider
 * route (dsh adapter id or pi-ai route) plus the model id, so the SAME model
 * served by different providers stays distinct. `assistant/message` names
 * its provider via `data.message.source`; usage chunks fall back to the last
 * `request/header` `data.header.config`; samples with no model information
 * land in the `unknown/unknown` bucket.
 */
function modelOf(event) {
	const source = event.data?.message?.source;
	if (source !== void 0 && source !== null && typeof source.model === "string") {
		return `${typeof source.provider === "string" && source.provider.length > 0 ? source.provider : "unknown"}/${source.model}`;
	}
	const config = event.data?.header?.config;
	if (config !== void 0 && config !== null && typeof config.model === "string") {
		return `${typeof config.provider === "string" && config.provider.length > 0 ? config.provider : "unknown"}/${config.model}`;
	}
	return void 0;
}

/** Day entry: totals plus a per-model, per-tariff bucket map. */
function entryOf(byDay, day) {
	let entry = byDay.get(day);
	if (entry === void 0) {
		entry = {
			totals: zeroBuckets(),
			models: new Map()
		};
		byDay.set(day, entry);
	}
	return entry;
}

/** One model's peak/idle bucket pair inside a day entry. */
function modelEntryOf(entry, model) {
	let split = entry.models.get(model);
	if (split === void 0) {
		split = { idle: zeroBuckets(), peak: zeroBuckets() };
		entry.models.set(model, split);
	}
	return split;
}

/** Sum a model's peak and idle buckets into one bucket set. */
function combinedOf(split) {
	const total = zeroBuckets();
	addInto(total, split.idle);
	addInto(total, split.peak);
	return total;
}

/**
 * One session's incremental fold state. `days` holds the already-folded
 * per-day entries; `lastSample`/`currentModel` let a later event slice keep
 * the replace-last-sample semantics and model attribution across fold
 * boundaries without replaying the whole log.
 */
export function createUsageState() {
	return {
		days: new Map(),
		lastSample: null,
		currentModel: null,
		consumed: 0
	};
}

/**
 * Fold a slice of NEW events onto an existing session state (mutating).
 * Replacements for the same (turn, step) subtract the previous sample's
 * buckets from the day/model bucket they were attributed to, so a slice
 * starting mid-step (e.g. a usage chunk at the tail of the previous fold)
 * stays exact.
 * @param state - session fold state (mutated in place).
 * @param events - the new events, in seq order, starting after the last fold.
 */
export function applyUsageDelta(state, events) {
	let last = state.lastSample;
	let currentModel = state.currentModel;
	for (const event of events) {
		if (event.type === "request/header") {
			const model = modelOf(event);
			if (model !== void 0) currentModel = model;
		}
		const sample = sampleOf(event);
		if (sample === void 0) continue;
		const buckets = bucketsOf(sample.usage);
		const model = modelOf(event) ?? currentModel ?? "unknown/unknown";
		const day = dayKey(event.time);
		const tariff = tariffAt(event.time);
		const entry = entryOf(state.days, day);
		if (last !== null && last.key === sample.key) {
			// Same turn/step re-reported: replace instead of double counting.
			// The previous sample must come out of the (day, model, tariff)
			// bucket it went into — a step that crosses a tariff boundary keeps
			// its two halves on either side.
			const previous = state.days.get(last.day);
			if (previous !== void 0) {
				subtractFrom(previous.totals, last.buckets);
				const previousSplit = previous.models.get(last.model);
				if (previousSplit !== void 0) {
					subtractFrom(previousSplit[last.tariff] ?? previousSplit.idle, last.buckets);
				}
			}
		}
		addInto(entry.totals, buckets);
		addInto(modelEntryOf(entry, model)[tariff], buckets);
		last = { key: sample.key, day, model, tariff, buckets };
	}
	state.lastSample = last;
	state.currentModel = currentModel;
}

/**
 * Fold one session's events into per-day, per-model token buckets.
 * @param events - session event log in seq order.
 * @returns Map<`YYYY-MM-DD`, { totals, models: Map<model, buckets> }> with
 *   only days that saw usage.
 */
export function foldUsage(events) {
	const state = createUsageState();
	applyUsageDelta(state, events);
	return state.days;
}

/**
 * Merge one session's folded days into a global per-day map.
 * @param byDay - global map to mutate.
 * @param sessionDays - session day map (from foldUsage or a state).
 */
export function mergeInto(byDay, sessionDays) {
	for (const [day, entry] of sessionDays) {
		const target = entryOf(byDay, day);
		addInto(target.totals, entry.totals);
		for (const [model, split] of entry.models) {
			const targetSplit = modelEntryOf(target, model);
			addInto(targetSplit.idle, split.idle);
			addInto(targetSplit.peak, split.peak);
		}
	}
}

/**
 * Merge one session fold into a global per-day map (convenience wrapper).
 * @param byDay - global map to mutate.
 * @param events - session events.
 */
export function consumeEvents(byDay, events) {
	mergeInto(byDay, foldUsage(events));
}

/**
 * Price one model's peak/idle split with the current price list.
 * @returns `{ priced, cost, costIdle, costPeak }`; `cost` is null when the
 *   model has no DeepSeek-official price.
 */
function priceOf(model, split) {
	const price = priceFor(model);
	if (price === null) return { priced: false, cost: null, costIdle: null, costPeak: null };
	const costIdle = estimate(split.idle, price.idle);
	const costPeak = estimate(split.peak, price.peak);
	return { priced: true, cost: costIdle + costPeak, costIdle, costPeak };
}

/**
 * Render a global per-day map into the wire shape for the usage endpoint.
 * Each model carries its peak/idle split and — when the route has a price —
 * the CNY estimate for each window; each day and the grand total carry the
 * sum of the priced models plus `unpricedTokens` so the UI can mark a partial
 * estimate instead of silently showing a too-small number.
 * @param byDay - day → entry map.
 * @param updatedAt - computation timestamp.
 * @returns `{ days, total, currency, tariffNow, updatedAt }` with `days`
 *   sorted ascending; each day carries `models` (descending by tokens).
 */
export function renderUsage(byDay, updatedAt) {
	const days = [...byDay.entries()]
		.map(([date, entry]) => {
			const models = [...entry.models.entries()]
				.map(([model, split]) => {
					const buckets = combinedOf(split);
					return {
						model,
						...buckets,
						tokens: totalTokens(buckets),
						cacheHitRate: cacheHitRate(buckets),
						idleTokens: totalTokens(split.idle),
						peakTokens: totalTokens(split.peak),
						...priceOf(model, split)
					};
				})
				.sort((a, b) => b.tokens - a.tokens);
			let cost = 0;
			let costIdle = 0;
			let costPeak = 0;
			let priced = false;
			let unpricedTokens = 0;
			for (const model of models) {
				if (model.cost === null) {
					unpricedTokens += model.tokens;
					continue;
				}
				cost += model.cost;
				costIdle += model.costIdle;
				costPeak += model.costPeak;
				priced = true;
			}
			return {
				date,
				...entry.totals,
				tokens: totalTokens(entry.totals),
				cacheHitRate: cacheHitRate(entry.totals),
				idleTokens: models.reduce((sum, model) => sum + model.idleTokens, 0),
				peakTokens: models.reduce((sum, model) => sum + model.peakTokens, 0),
				priced,
				cost: priced ? cost : null,
				costIdle: priced ? costIdle : null,
				costPeak: priced ? costPeak : null,
				unpricedTokens,
				models
			};
		})
		.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
	const total = zeroBuckets();
	let cost = 0;
	let costIdle = 0;
	let costPeak = 0;
	let unpricedTokens = 0;
	for (const day of days) {
		cost += day.cost ?? 0;
		costIdle += day.costIdle ?? 0;
		costPeak += day.costPeak ?? 0;
		unpricedTokens += day.unpricedTokens ?? 0;
	}
	for (const [, entry] of byDay) addInto(total, entry.totals);
	return {
		days,
		total: {
			...total,
			tokens: totalTokens(total),
			cacheHitRate: cacheHitRate(total),
			cost: days.some((day) => day.cost !== null) ? cost : null,
			costIdle: days.some((day) => day.cost !== null) ? costIdle : null,
			costPeak: days.some((day) => day.cost !== null) ? costPeak : null,
			unpricedTokens
		},
		currency: PRICING_CURRENCY,
		tariffNow: tariffAt(updatedAt),
		updatedAt
	};
}
