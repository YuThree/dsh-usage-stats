/**
 * Pricing + tariff-split fold tests. Run with:
 *   node scripts/test-pricing.mjs
 *
 * The tariff cases are anchored on 2026-10-26 (a Monday) and the 2026
 * statutory calendar, so they fail loudly if the window or holiday logic
 * drifts.
 */
import assert from "node:assert/strict";
import { priceFor, estimate, tariffAt, isHoliday, beijingClock } from "../lib/pricing.js";
import { applyUsageDelta, createUsageState, foldUsage, renderUsage } from "../lib/usage.js";
import { parseSession, serializeSession } from "../lib/index.js";

const at = (iso) => Date.parse(iso);


//#region tariff windows
const cases = [
	["2026-10-26T08:59:00+08:00", "idle", "just before the morning window"],
	["2026-10-26T09:00:00+08:00", "peak", "morning window opens"],
	["2026-10-26T11:59:59+08:00", "peak", "last second of the morning window"],
	["2026-10-26T12:00:00+08:00", "idle", "lunch break"],
	["2026-10-26T13:59:00+08:00", "idle", "lunch break end"],
	["2026-10-26T14:00:00+08:00", "peak", "afternoon window opens"],
	["2026-10-26T17:59:00+08:00", "peak", "last minute of the afternoon window"],
	["2026-10-26T18:00:00+08:00", "idle", "afternoon window closes"],
	["2026-10-25T10:00:00+08:00", "idle", "Sunday"],
	["2026-10-10T10:00:00+08:00", "idle", "make-up working Saturday stays idle"],
	["2026-10-01T10:00:00+08:00", "idle", "National Day (Thursday)"],
	["2026-02-17T10:00:00+08:00", "idle", "Spring Festival (Tuesday)"],
	["2026-05-01T10:00:00+08:00", "idle", "Labour Day (Friday)"]
];
for (const [iso, expected, label] of cases) {
	assert.equal(tariffAt(at(iso)), expected, label);
}

// The schedule is Beijing time regardless of the host zone.
assert.equal(tariffAt(at("2026-10-26T01:30:00Z")), "peak", "09:30 Beijing == 01:30 UTC");
assert.equal(beijingClock(at("2026-10-26T16:30:00Z")).date, "2026-10-27", "16:30 UTC is the next Beijing day");
assert.equal(isHoliday(at("2026-10-01T04:00:00Z")), true);
//#endregion

//#region price list
const flash = priceFor("deepseek-official/deepseek-flash");
assert.deepEqual(flash.idle, { input: 1, cacheRead: 0.02, output: 4 });
assert.deepEqual(flash.peak, { input: 2, cacheRead: 0.04, output: 8 });
const pro = priceFor("deepseek-official/deepseek-v4-pro");
assert.deepEqual(pro.idle, { input: 4.5, cacheRead: 0.15, output: 13.5 });
assert.deepEqual(pro.peak, { input: 9, cacheRead: 0.3, output: 27 });
assert.equal(priceFor("deepseek-official/deepseek-v4-flash"), flash, "alias resolves");
assert.equal(priceFor("openrouter/deepseek-flash"), null, "non-official route is unpriced");
assert.equal(priceFor("deepseek-official/deepseek-chat"), null, "retired id is unpriced");

const million = { inputTokens: 1e6, cacheReadTokens: 1e6, outputTokens: 1e6, cacheWriteTokens: 0 };
assert.equal(estimate(million, flash.idle), 1 + 0.02 + 4);
assert.equal(estimate(million, flash.peak), 2 + 0.04 + 8);
//#endregion

//#region fold + render
let seq = 0;
function sample(time, data) {
	seq += 1;
	const { provider = "deepseek-official", model = "deepseek-flash", turn = 1, step = 1, ...usage } = data;
	return {
		type: "assistant/message",
		seq,
		time,
		data: {
			turn,
			step,
			usage: {
				inputTokens: usage.inputTokens ?? 0,
				outputTokens: usage.outputTokens ?? 0,
				cacheReadTokens: usage.cacheReadTokens ?? 0,
				cacheWriteTokens: usage.cacheWriteTokens ?? 0
			},
			message: { source: { kind: "model", provider, model } }
		}
	};
}

// One day, both windows: 1M input idle + 1M output idle + 1M output peak.
const day = renderUsage(foldUsage([
	sample(at("2026-10-26T08:10:00+08:00"), { inputTokens: 1e6, outputTokens: 1e6 }),
	sample(at("2026-10-26T10:10:00+08:00"), { outputTokens: 1e6, turn: 2 })
]), at("2026-10-26T10:20:00+08:00")).days[0];
assert.equal(day.costIdle, 1 + 4, "idle input+output at flash idle rates");
assert.equal(day.costPeak, 8, "peak output at flash peak rate");
assert.equal(day.cost, 13, "day cost sums both windows");
assert.equal(day.idleTokens, 2e6);
assert.equal(day.peakTokens, 1e6);
assert.equal(day.models[0].priced, true);
assert.equal(day.unpricedTokens, 0);

// A re-reported (turn, step) replaces its earlier sample in the SAME tariff
// bucket, leaving the other bucket untouched.
const state = createUsageState();
applyUsageDelta(state, [sample(at("2026-10-26T08:05:00+08:00"), { inputTokens: 1e6, turn: 7 })]);
applyUsageDelta(state, [sample(at("2026-10-26T10:05:00+08:00"), { inputTokens: 2e6, turn: 7 })]);
const replaced = renderUsage(state.days, at("2026-10-26T10:06:00+08:00")).days[0];
assert.equal(replaced.idleTokens, 0, "replaced sample leaves the idle bucket");
assert.equal(replaced.peakTokens, 2e6, "replacement lands in the peak bucket");
assert.equal(replaced.cost, 4, "2M peak input at flash peak rate");

// Unpriced routes stay out of the money and are surfaced as a token count.
const mixed = renderUsage(foldUsage([
	sample(at("2026-10-26T10:00:00+08:00"), { inputTokens: 1e6 }),
	sample(at("2026-10-26T10:00:00+08:00"), { provider: "openrouter", model: "deepseek-flash", inputTokens: 5e6, turn: 2 })
]), at("2026-10-26T10:30:00+08:00")).days[0];
assert.equal(mixed.cost, 2, "only the official route is priced");
assert.equal(mixed.unpricedTokens, 5e6);
assert.equal(mixed.models.find((model) => model.model.startsWith("openrouter/")).priced, false);

// A day with no priced route reports "unknown cost" rather than ¥0.00.
const unpricedOnly = renderUsage(foldUsage([
	sample(at("2026-10-26T10:00:00+08:00"), { provider: "zai", model: "glm-5", inputTokens: 1e6 })
]), at("2026-10-26T10:05:00+08:00"));
assert.equal(unpricedOnly.days[0].cost, null);
assert.equal(unpricedOnly.days[0].unpricedTokens, 1e6);
assert.equal(unpricedOnly.total.cost, null);

// A holiday weekday bills at the idle rate even inside the 10:00 window.
const holiday = renderUsage(foldUsage([
	sample(at("2026-10-01T10:00:00+08:00"), { inputTokens: 1e6 })
]), at("2026-10-01T10:05:00+08:00")).days[0];
assert.equal(holiday.costIdle, 1);
assert.equal(holiday.costPeak, 0);
//#endregion

//#region cache round-trip
const cached = createUsageState();
applyUsageDelta(cached, [sample(at("2026-10-26T10:00:00+08:00"), { inputTokens: 1e6 })]);
const wire = JSON.parse(JSON.stringify(serializeSession(cached)));
const restored = parseSession(wire);
assert.equal(restored.lastSample.tariff, "peak", "last sample keeps its tariff across a restart");
const before = renderUsage(cached.days, at("2026-10-26T10:05:00+08:00"));
const after = renderUsage(restored.days, at("2026-10-26T10:05:00+08:00"));
assert.equal(after.days[0].cost, before.days[0].cost);
assert.equal(after.days[0].peakTokens, 1e6);
//#endregion

console.log("pricing tests passed");
