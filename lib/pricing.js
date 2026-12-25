/**
 * dsh-usage-stats — DeepSeek price list and tariff-window resolution.
 *
 * The platform bills by two tariff windows in Beijing time (UTC+8):
 *
 *   peak — Monday–Friday, 09:00–12:00 and 14:00–18:00, excluding Chinese
 *          statutory holidays;
 *   idle — every other moment, including weekends and statutory holidays
 *          all day. (Make-up workday weekends stay idle: the platform's own
 *          clarification says weekends bill at the idle tariff regardless.)
 *
 * Idle is exactly half of the peak rate for every bucket, so the table below
 * stores both explicitly; a price change must touch both rows.
 *
 * Prices are CNY per 1,000,000 tokens and cover the DeepSeek-official route
 * only. Other providers' tokens are deliberately left unpriced instead of
 * being estimated with DeepSeek rates.
 *
 * Source: https://api-docs.deepseek.com/zh-cn/quick_start/pricing/ (2026-10)
 * and https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm for the
 * 2026 holiday calendar.
 *
 * @module dsh-usage-stats/pricing
 */

/** Currency of every rate in {@link PRICES}. */
export const PRICING_CURRENCY = "CNY";

/**
 * Per-model rates, CNY per 1M tokens. `input` is the cache-MISS prompt price
 * (DeepSeek reports cache writes as miss tokens, so writes need no separate
 * bucket); `cacheRead` is the cache-HIT prompt price.
 */
export const PRICES = {
	"deepseek-flash": {
		idle: { input: 1, cacheRead: 0.02, output: 4 },
		peak: { input: 2, cacheRead: 0.04, output: 8 }
	},
	"deepseek-v4-pro": {
		idle: { input: 4.5, cacheRead: 0.15, output: 13.5 },
		peak: { input: 9, cacheRead: 0.3, output: 27 }
	}
};

/** Retired/renamed ids that still bill as their successor. */
const ALIASES = new Map([
	["deepseek-v4-flash", "deepseek-flash"],
	["deepseek-v4-flash-vision-exp", "deepseek-flash"],
	["deepseek-v4-pro", "deepseek-v4-pro"]
]);

/** Routes known to bill at the DeepSeek-official price list. */
const OFFICIAL_PROVIDERS = new Set(["deepseek", "deepseek-official"]);

/**
 * Chinese statutory holidays (2026 arrangement, 国办发明电〔2025〕7号).
 * Only weekday entries can change a tariff — weekends are idle anyway — but
 * the full ranges are kept so the set reads like the official calendar.
 * Make-up workdays (调休上班的周末) need no entry: they stay idle.
 */
const HOLIDAY_RANGES = [
	["2026-01-01", "2026-01-03"], // 元旦
	["2026-02-15", "2026-02-23"], // 春节
	["2026-04-04", "2026-04-06"], // 清明
	["2026-05-01", "2026-05-05"], // 劳动节
	["2026-06-19", "2026-06-21"], // 端午
	["2026-09-25", "2026-09-27"], // 中秋
	["2026-10-01", "2026-10-07"] // 国庆
];

const HOLIDAYS = (() => {
	const set = new Set();
	for (const [from, to] of HOLIDAY_RANGES) {
		const end = Date.parse(`${to}T00:00:00Z`);
		for (let time = Date.parse(`${from}T00:00:00Z`); time <= end; time += 86400000) {
			set.add(new Date(time).toISOString().slice(0, 10));
		}
	}
	return set;
})();

/** Milliseconds in one Beijing-time hour. China has had no DST since 1991. */
const BEIJING_OFFSET_MS = 8 * 3600000;
const PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];

/**
 * Beijing-time calendar facts for an epoch instant.
 * @param {number} timeMs - epoch milliseconds.
 * @returns {{ date: string, weekday: number, minutes: number }} `date` is
 *   `YYYY-MM-DD`, `weekday` is 0 (Sunday) … 6, `minutes` is the minute of day.
 */
export function beijingClock(timeMs) {
	const shifted = new Date(timeMs + BEIJING_OFFSET_MS);
	const year = shifted.getUTCFullYear();
	const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
	const day = String(shifted.getUTCDate()).padStart(2, "0");
	return {
		date: `${year}-${month}-${day}`,
		weekday: shifted.getUTCDay(),
		minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes()
	};
}

/** Is this instant inside a peak window? */
export function isPeakTime(timeMs) {
	const clock = beijingClock(timeMs);
	if (clock.weekday === 0 || clock.weekday === 6) return false;
	if (HOLIDAYS.has(clock.date)) return false;
	return PEAK_WINDOWS.some(([from, to]) => clock.minutes >= from && clock.minutes < to);
}

/**
 * Tariff key for an instant: `"peak"` or `"idle"`.
 * @param {number} timeMs - epoch milliseconds.
 * @returns {"peak" | "idle"}
 */
export function tariffAt(timeMs) {
	return isPeakTime(timeMs) ? "peak" : "idle";
}

/** Is `timeMs` a Chinese statutory holiday (Beijing date)? */
export function isHoliday(timeMs) {
	return HOLIDAYS.has(beijingClock(timeMs).date);
}

/**
 * Split a `provider/model` attribution key into its parts.
 * @param {string} key - e.g. `deepseek-official/deepseek-flash`.
 * @returns {{ provider: string, model: string }}
 */
export function splitModelKey(key) {
	const slash = typeof key === "string" ? key.indexOf("/") : -1;
	if (slash === -1) return { provider: "", model: typeof key === "string" ? key : "" };
	return { provider: key.slice(0, slash), model: key.slice(slash + 1) };
}

/**
 * Rate row for a `provider/model` key, or null when the route is not billed
 * at DeepSeek-official prices (other providers, unknown models).
 * @param {string} modelKey - `provider/model` attribution key.
 * @returns {{ idle: {input:number,cacheRead:number,output:number}, peak: {...} } | null}
 */
export function priceFor(modelKey) {
	const { provider, model } = splitModelKey(modelKey);
	if (!OFFICIAL_PROVIDERS.has(provider)) return null;
	const canonical = ALIASES.get(model) ?? model;
	return PRICES[canonical] ?? null;
}

/**
 * Cost of one token bucket (all four counters) at one rate row.
 * Cache-write tokens are not priced separately: DeepSeek already reports
 * cache writes as cache-miss input tokens.
 * @param {{inputTokens:number, cacheReadTokens:number, outputTokens:number}} buckets
 * @param {{input:number, cacheRead:number, output:number}} rates - CNY / 1M.
 * @returns {number} CNY.
 */
export function estimate(buckets, rates) {
	return ((buckets.inputTokens ?? 0) / 1e6) * rates.input
		+ ((buckets.cacheReadTokens ?? 0) / 1e6) * rates.cacheRead
		+ ((buckets.outputTokens ?? 0) / 1e6) * rates.output;
}
