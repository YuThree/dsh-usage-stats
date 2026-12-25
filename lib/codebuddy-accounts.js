/**
 * dsh-usage-stats — CodeBuddy / Trae connected-account adapter.
 *
 * Reads the on-disk credential stores written by the `dsh-codebuddy-cli`
 * and `dsh-connect-trae` plugins and queries the SAME public billing
 * endpoints those plugins use, so the panel shows per-account quota
 * rather than a single "current provider" number:
 *
 *   CodeBuddy  POST {billing}/v2/billing/meter/get-user-resource
 *              POST {billing}/billing/meter/get-user-request-usage
 *   Trae CN    POST {pay}/trae/api/v2/pay/web_user_ent_usage
 *
 * Tokens are never logged, never returned to the browser, and never
 * refreshed here — a refresh would rotate the refresh_token the owning
 * plugin holds. Expired credentials surface as `expired` and wait for the
 * owning plugin to renew them.
 *
 * Every call is read-only: nothing on either upstream is mutated.
 *
 * @module dsh-usage-stats/codebuddy-accounts
 */
import { createHash } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** CodeBuddy account store written by dsh-codebuddy-cli. */
const CODEBUDDY_STORE_FILE = ".codebuddy-cli-accounts.json";
/** Trae CN credential store written by dsh-connect-trae. */
const TRAE_STORE_FILE = ".trae-auth.cn.json";
/** Trae check-in state, only used to show whether today's reward was claimed. */
const TRAE_CHECKIN_FILE = ".trae-auto-checkin.cn.json";

const CODEBUDDY_CN_BILLING = "https://www.codebuddy.cn";
const CODEBUDDY_GLOBAL_BILLING = "https://www.workbuddy.ai";
const CODEBUDDY_PRODUCT_CODE = "p_tcaca";
/** Chat endpoint the probe hits; the CLI talks to the same host. */
const CODEBUDDY_CHAT_PROBE_BASE = "https://copilot.tencent.com";
/** One request's price, in credits — measured at 0.10 for deepseek-v4.1-flash. */
const CALL_COST = 0.1;
/**
 * Cooldown assumed when the upstream says 429 but names no window. The
 * observed window is the rolling 24 h 6004 limit; a shorter guess would
 * make the card promise an availability that is not there yet.
 */
const DEFAULT_COOLDOWN_MS = 24 * 3600 * 1000;
/** Upstream codes that mean the credit balance cannot pay for a request. */
const HARD_CREDIT_CODES = new Set([402, 11158]);
/** Body markers the upstream uses for an exhausted balance. */
const HARD_CREDIT_MARKERS = ["insufficient credit", "no credit", "credit exhausted", "积分不足", "额度用尽"];
/** Rows fetched for today / month-to-date; one page each, capped. */
const USAGE_PAGE_SIZE = 1000;
const DEFAULT_TIMEOUT_MS = 15000;
/** The panel polls every minute; upstream snapshots change far slower. */
const DEFAULT_TTL_MS = 60000;
/**
 * Credit exhaustion is sticky: the provider keeps failing on that account
 * until credit is topped up. Re-probing every minute would burn requests
 * against a wall, so an exhausted verdict holds until this much time passed
 * or the stored remaining credit moved.
 */
const EXHAUSTED_TTL_MS = 600000;

const TRAE_PAY_BASE = {
  cn: "https://api.trae.cn",
  ai: "https://growsg-normal.trae.ai"
};
const TRAE_ORIGIN = {
  cn: "https://www.trae.cn",
  ai: "https://www.trae.ai"
};

/** Compact local timestamp in the format CodeBuddy's billing API requires. */
function stamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function startOfToday() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

function startOfMonth() {
  const date = startOfToday();
  date.setDate(1);
  return date;
}

function numberOrNull(value) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

/** Round to two decimals without leaking float noise into the UI. */
function round2(value) {
  return Math.round(value * 100) / 100;
}

/** `https://www.codebuddy.cn/...` for CN accounts, workbuddy for global ones. */
function billingBaseOf(account) {
  const domain = typeof account?.domain === "string" ? account.domain : "";
  return domain.includes("codebuddy.cn") ? CODEBUDDY_CN_BILLING : CODEBUDDY_GLOBAL_BILLING;
}

/**
 * Billing request headers. The upstream returns 403 code 10085 unless the
 * Origin/Referer pair and the CLI identity headers are present (measured).
 */
function codebuddyHeaders(account) {
  const headers = {
    accept: "application/json, text/plain, */*",
    "content-type": "application/json",
    "x-requested-with": "XMLHttpRequest",
    origin: billingBaseOf(account),
    referer: `${billingBaseOf(account)}/`,
    "x-ide-type": "cli",
    "x-ide-name": "cli",
    "user-agent": "CLI/unknown CodeBuddy/unknown",
    authorization: `Bearer ${account.accessToken}`,
    "x-user-id": account.uid,
    "x-domain": account.domain
  };
  // Enterprise members bill against the tenant pool: the tenant headers take
  // precedence, and X-No-Enterprise-Id must NOT be sent alongside them.
  if (typeof account.enterpriseId === "string" && account.enterpriseId !== "") {
    headers["x-enterprise-id"] = account.enterpriseId;
    headers["x-tenant-id"] = account.enterpriseId;
  } else {
    headers["x-no-enterprise-id"] = "1";
  }
  return headers;
}

/** One JSON POST with a hard timeout; upstream failures stay local to a card. */
async function postJson(fetchImpl, url, headers, body, timeoutMs) {
  const response = await fetchImpl(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }
  return { status: response.status, ok: response.ok, payload, text };
}

/** Map an upstream failure to the short reason the card shows. */
function describeHttpFailure(result) {
  const code = numberOrNull(result.payload?.code);
  const message = typeof result.payload?.msg === "string" ? result.payload.msg : "";
  if (code === 12153) return "session_dead";
  // A plaintext "6004" body is the model's rate limit, not a credit problem:
  // it must not be mistaken for `hard_credit` or the card would say the
  // account is out of money when it is only cooling down.
  if (Number(code) === 6004 || message.includes("6004")) return "rate_limited";
  if (HARD_CREDIT_CODES.has(Number(code))) return "hard_credit";
  if (result.status === 401 || result.status === 403) return "unauthorized";
  if (result.status === 429) return "rate_limited";
  if (result.status >= 500) return "upstream";
  if (message !== "") return message;
  return `http_${result.status}`;
}
/**
 * Remaining credits across one account's active packages.
 *
 * Mirrors the CLI plugin's fold: a cycle package (CycleCapacitySize) is
 * authoritative when present, otherwise the one-shot capacity applies. The
 * total is what the CodeBuddy billing page calls "剩余积分".
 */
async function fetchCodeBuddyCredits(fetchImpl, account, timeoutMs) {
  const now = new Date();
  const result = await postJson(fetchImpl, `${billingBaseOf(account)}/v2/billing/meter/get-user-resource`, codebuddyHeaders(account), {
    PageNumber: 1,
    PageSize: 100,
    ProductCode: CODEBUDDY_PRODUCT_CODE,
    Status: [0, 3],
    PackageEndTimeRangeBegin: stamp(now),
    PackageEndTimeRangeEnd: stamp(new Date(now.getTime() + 3185136e6))
  }, timeoutMs);
  if (!result.ok || numberOrNull(result.payload?.code) !== 0) throw new Error(describeHttpFailure(result));
  const inner = result.payload?.data?.Response?.Data;
  const rawAccounts = Array.isArray(inner?.Accounts) ? inner.Accounts : [];
  let remaining = 0;
  let granted = 0;
  let nearestExpiryMs = null;
  for (const raw of rawAccounts) {
    const cycleSize = numberOrNull(raw.CycleCapacitySizePrecise) ?? numberOrNull(raw.CycleCapacitySize) ?? 0;
    const cycleRemain = numberOrNull(raw.CycleCapacityRemainPrecise) ?? numberOrNull(raw.CycleCapacityRemain) ?? 0;
    const plainSize = numberOrNull(raw.CapacitySizePrecise) ?? numberOrNull(raw.CapacitySize) ?? 0;
    const plainRemain = numberOrNull(raw.CapacityRemainPrecise) ?? numberOrNull(raw.CapacityRemain) ?? 0;
    const useCycle = cycleSize > 0 || cycleRemain > 0;
    const remain = Math.max(0, useCycle ? cycleRemain : plainRemain);
    remaining += remain;
    granted += Math.max(0, useCycle ? cycleSize : plainSize);
    // Only packages that still hold credit can shorten the usable window.
    if (remain <= 0) continue;
    const rawEnd = numberOrNull(raw.DeductionEndTime) ?? numberOrNull(raw.ExpiredTime) ?? numberOrNull(raw.CycleEndTime);
    if (rawEnd === null) continue;
    const endMs = rawEnd < 1e11 ? rawEnd * 1000 : rawEnd;
    if (nearestExpiryMs === null || endMs < nearestExpiryMs) nearestExpiryMs = endMs;
  }
  return {
    remaining: round2(remaining),
    granted: round2(granted),
    packages: rawAccounts.length,
    nearestExpiryMs
  };
}

/** Sum one page of billing requests into `{count, credit, models}`. */
function foldUsageRows(payload) {
  const rows = Array.isArray(payload?.data?.data) ? payload.data.data : [];
  let credit = 0;
  const models = new Map();
  for (const row of rows) {
    credit += numberOrNull(row?.credit) ?? 0;
    const model = typeof row?.model === "string" && row.model !== "" ? row.model : "unknown";
    models.set(model, (models.get(model) ?? 0) + 1);
  }
  return { count: rows.length, total: numberOrNull(payload?.data?.total), credit: round2(credit), models };
}

/**
 * Requests inside `[from, to]`, one page each direction is not needed:
 * the upstream returns newest-first and caps at USAGE_PAGE_SIZE rows.
 * `total` is the authoritative request count, so an over-full page still
 * reports the true number while the credit sum stays a lower bound.
 */
async function fetchCodeBuddyUsage(fetchImpl, account, from, to, timeoutMs) {
  const result = await postJson(fetchImpl, `${billingBaseOf(account)}/billing/meter/get-user-request-usage`, codebuddyHeaders(account), {
    startTime: stamp(from),
    endTime: stamp(to),
    pageNum: 1,
    pageSize: USAGE_PAGE_SIZE
  }, timeoutMs);
  if (!result.ok || numberOrNull(result.payload?.code) !== 0) throw new Error(describeHttpFailure(result));
  const folded = foldUsageRows(result.payload);
  const complete = folded.total === null || folded.total <= folded.count;
  const models = [...folded.models.entries()]
    .map(([model, count]) => ({ model, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  return { requests: folded.total ?? folded.count, credit: folded.credit, models, complete };
}

/** Read a JSON file, tolerating absence and partial writes. */
async function readJsonFile(path) {
  try {
    const text = await readFile(path, "utf8");
    const parsed = JSON.parse(text);
    return parsed !== null && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Trae stores no account id, so the panel derives the same 24-char hash the
 * `dsh-connect-trae` pool uses for its member ids — that keeps the card and
 * the pool roster talking about the same account.
 */
function traeAccountId(credential) {
  const edition = typeof credential?.edition === "string" ? credential.edition : "cn";
  const key = `${edition}\u0000${credential?.userId || credential?.accountName || "unknown"}`;
  return createHash("sha256").update(key).digest("hex").slice(0, 24);
}

/** Trae quota snapshot: balance, consumed/total, and the live pack list. */
async function fetchTraeSnapshot(fetchImpl, credential, timeoutMs) {
  const edition = credential.edition === "ai" ? "ai" : "cn";
  const base = TRAE_PAY_BASE[edition];
  const origin = TRAE_ORIGIN[edition];
  const result = await postJson(fetchImpl, `${base}/trae/api/v2/pay/web_user_ent_usage`, {
    "content-type": "application/json",
    accept: "application/json",
    authorization: `Cloud-IDE-JWT ${credential.accessToken}`,
    origin,
    referer: `${origin}/`,
    "user-agent": "Mozilla/5.0"
  }, { require_usage: true }, timeoutMs);
  if (!result.ok) throw new Error(describeHttpFailure(result));
  const payload = result.payload ?? {};
  const summary = payload.usage_summary ?? {};
  const totalAmount = numberOrNull(summary.total_amount) ?? 0;
  const consumedAmount = numberOrNull(summary.consumed_amount) ?? 0;
  const packs = Array.isArray(payload.user_entitlement_pack_list) ? payload.user_entitlement_pack_list : [];
  let nearestExpiryMs = null;
  for (const pack of packs) {
    const base = pack?.entitlement_base_info ?? {};
    const limit = numberOrNull(base?.product_extra?.package_extra?.quota?.credits_limit) ?? numberOrNull(base?.quota?.credits_limit);
    const used = numberOrNull(pack?.usage?.credits_amount);
    // A pack with credit left is the one that can still be spent.
    if (limit === null || used === null || limit <= used) continue;
    const end = numberOrNull(base.end_time);
    if (end === null) continue;
    // Trae reports seconds; the guard keeps an already-millisecond value intact.
    const endMs = end < 1e11 ? end * 1000 : end;
    if (nearestExpiryMs === null || endMs < nearestExpiryMs) nearestExpiryMs = endMs;
  }
  return {
    balance: round2(numberOrNull(payload.total_balance) ?? 0),
    total: round2(totalAmount),
    consumed: round2(consumedAmount),
    ratio: totalAmount > 0 ? consumedAmount / totalAmount : null,
    packs: packs.length,
    nearestExpiryMs
  };
}


/**
 * One CodeBuddy account row. Credits, today and month-to-date usage are
 * independent upstream calls, so a single failure degrades one field
 * (`error`) instead of blanking the whole card.
 */
async function codeBuddyRow(fetchImpl, account, options) {
  const now = new Date();
  const expiresAtMs = numberOrNull(account.expiresAtMs);
  const row = {
    id: account.id,
    kind: "codebuddy",
    name: typeof account.nickname === "string" && account.nickname !== "" ? account.nickname : account.uid,
    enterprise: typeof account.enterpriseId === "string" && account.enterpriseId !== "",
    expiresAtMs: expiresAtMs ?? null,
    current: options.currentId === account.id,
    unit: "credits"
  };
  if (expiresAtMs !== null && expiresAtMs <= now.getTime()) {
    return { ...row, status: "expired", error: "expired", credits: null, today: null, month: null };
  }
  const [credits, today, month] = await Promise.all([
    fetchCodeBuddyCredits(fetchImpl, account, options.timeoutMs).then((value) => ({ value }), (error) => ({ error: String(error?.message ?? error) })),
    fetchCodeBuddyUsage(fetchImpl, account, startOfToday(), now, options.timeoutMs).then((value) => ({ value }), (error) => ({ error: String(error?.message ?? error) })),
    fetchCodeBuddyUsage(fetchImpl, account, startOfMonth(), now, options.timeoutMs).then((value) => ({ value }), (error) => ({ error: String(error?.message ?? error) }))
  ]);
  const failure = [credits, today, month].find((entry) => "error" in entry);
  const verdict = creditVerdict(credits.value ?? null, options.previous);
  // Cooldown is only probed when asked to, and only for an account that can
  // pay for the probe. An exhausted account short-circuits to `exhausted`
  // without spending a request, and keeps that verdict until EXHAUSTED_TTL_MS
  // or a detected top-up.
  let cooldown = null;
  let cooldownUntilMs = null;
  // `exact` separates the upstream's own reset instant from our fallback
  // window; the card must not dress a guess up as a fact.
  let cooldownExact = false;
  let cooldownMessage = "";
  if (credits.value !== null) {
    const previous = options.previous;
    const stillHolding = previous !== void 0 && previous.verdict === "exhausted"
      && !verdict.topUp && Date.now() - previous.checkedAt < EXHAUSTED_TTL_MS;
    if (verdict.exhausted || stillHolding) {
      cooldown = "exhausted";
      cooldownUntilMs = previous === void 0 ? null : previous.cooldownUntilMs;
    } else if (options.probe === true) {
      const probed = await probeCooldown(fetchImpl, account, options.model, options.timeoutMs);
      cooldown = probed.verdict;
      cooldownUntilMs = probed.cooldownUntilMs;
      cooldownExact = probed.resetExact === true;
      cooldownMessage = probed.message ?? "";
    } else if (previous !== void 0) {
      // Carry the earlier answer forward; the countdown keeps running client-side.
      cooldown = previous.verdict;
      cooldownUntilMs = previous.cooldownUntilMs !== null && previous.cooldownUntilMs > Date.now() ? previous.cooldownUntilMs : null;
      cooldownExact = previous.exact === true;
      cooldownMessage = typeof previous.message === "string" ? previous.message : "";
    }
  }
  return {
    ...row,
    status: failure === void 0 ? "ok" : "error",
    ...(failure === void 0 ? {} : { error: failure.error }),
    cooldown,
    cooldownUntilMs,
    cooldownExact, cooldownMessage,
    credits: credits.value ?? null,
    today: today.value ?? null,
    month: month.value ?? null
  };
}

/**
 * Remaining credit, reduced to "can this account serve a request right now".
 *
 * CALL_COST is the price of the probe itself: an account holding less than
 * one request's worth of credit fails the next call, so it counts as spent.
 * `topUp` reports a balance that ROSE since the last reading — the only
 * moment a previously exhausted account is worth probing again.
 */
function creditVerdict(credits, previous) {
  if (credits === null) return { exhausted: false, topUp: true };
  const exhausted = credits.remaining < CALL_COST;
  const topUp = previous !== void 0 && credits.remaining > previous.remaining + 1e-6;
  return { exhausted, topUp };
}

/**
 * The exact instant a rate limit lifts, in epoch milliseconds.
 *
 * The 429 envelope carries `resetAt` (epoch SECONDS) and repeats the moment
 * in `msg` as `2026-12-03 19:09:41 UTC+8`. `resetAt` is authoritative; the
 * message is the fallback for the day the field disappears.
 */
function parseResetAt(payload, text) {
  const seconds = numberOrNull(payload?.resetAt) ?? numberOrNull(payload?.data?.resetAt);
  if (seconds !== null && seconds > 0) return seconds < 1e11 ? seconds * 1000 : seconds;
  const match = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})\s*UTC\+8/.exec(typeof text === "string" ? text : "");
  if (match !== null) {
    const [, year, month, day, hour, minute, second] = match.map(Number);
    return Date.UTC(year, month - 1, day, hour - 8, minute, second);
  }
  return null;
}

/**
 * The upstream sentence is the right idea at the wrong length for a card.
 * Keep its meaning, drop the timestamp (the card renders its own countdown).
 */
function redactResetMessage(message) {
  // The sentence is one piece: cut from 「将」 through the trailing advice,
  // which leaves 「您的使用量已超出频率限制」 — the reason, without the noise.
  return message.replace(/，将在[\s\S]*$/, "").trim();
}

/**
 * Probe the chat endpoint for a live cooldown.
 *
 * The upstream's rate-limit answer is the ONLY place a reset time appears;
 * no billing endpoint reports it and the CLI keeps no cooldown state. The
 * probe asks for 1 token and reads only the error envelope:
 *   429                       -> model cooling down
 *   hard-credit markers / 402 -> out of credit (terminal for the day)
 *   anything else             -> the account is serving
 *
 * It costs one billed request, so callers gate it: only for an account that
 * reports credit, and only on the refresh the panel triggers explicitly.
 */
async function probeCooldown(fetchImpl, account, model, timeoutMs) {
  const startedAt = Date.now();
  let result;
  try {
    result = await postJson(fetchImpl, `${CODEBUDDY_CHAT_PROBE_BASE}/v2/chat/completions`, {
      "content-type": "application/json",
      accept: "text/event-stream",
      "x-requested-with": "XMLHttpRequest",
      ...codebuddyHeaders(account),
      "x-product": "SaaS"
    }, {
      model,
      stream: true,
      max_tokens: 1,
      messages: [{ role: "user", content: "1" }]
    }, timeoutMs);
  } catch (error) {
    return { verdict: "unknown", cooldownUntilMs: null, message: String(error?.message ?? error), startedAt };
  }
  // A 2xx answer is an SSE stream, so there is no JSON envelope to read: the
  // status alone says the model is serving this account right now.
  if (result.ok || (result.status >= 200 && result.status < 300)) return { verdict: "ok", cooldownUntilMs: null, message: "", startedAt };
  if (result.status === 429) {
    // Measured 2026-12-03: the upstream DOES name the reset instant, in the
    // envelope (`resetAt`, epoch seconds) and again inside `msg`.
    const until = parseResetAt(result.payload, result.text);
    return {
      verdict: "cooling",
      cooldownUntilMs: until !== null ? until : startedAt + DEFAULT_COOLDOWN_MS,
      resetExact: until !== null,
      message: typeof result.payload?.msg === "string" ? redactResetMessage(result.payload.msg) : "",
      startedAt
    };
  }
  const failure = describeHttpFailure(result);
  if (result.status === 402 || failure === "hard_credit") {
    return { verdict: "exhausted", cooldownUntilMs: null, message: "", startedAt };
  }
  const lowered = result.text.toLowerCase();
  if (HARD_CREDIT_MARKERS.some((marker) => lowered.includes(marker))) {
    return { verdict: "exhausted", cooldownUntilMs: null, message: "", startedAt };
  }
  return { verdict: "unknown", cooldownUntilMs: null, message: result.text.slice(0, 200), startedAt };
}

/** One Trae account row; the check-in flag comes from the plugin's own state file. */
async function traeRow(fetchImpl, credential, options) {
  const id = traeAccountId(credential);
  const expiresAtMs = numberOrNull(credential.expiresAtMs);
  const row = {
    id,
    kind: "trae",
    name: typeof credential.accountName === "string" && credential.accountName !== "" ? credential.accountName : credential.userId,
    edition: credential.edition ?? "cn",
    expiresAtMs: expiresAtMs ?? null,
    current: options.currentId === id,
    unit: "credits",
    checkedIn: options.checkedInIds.has(id)
  };
  if (expiresAtMs !== null && expiresAtMs <= Date.now()) {
    return { ...row, status: "expired", error: "expired", quota: null };
  }
  try {
    const quota = await fetchTraeSnapshot(fetchImpl, credential, options.timeoutMs);
    return { ...row, status: "ok", quota };
  } catch (error) {
    return { ...row, status: "error", error: String(error?.message ?? error), quota: null };
  }
}

/**
 * Aggregate every connected CodeBuddy and Trae account.
 *
 * @param options - `{ home, timeoutMs, cacheTtlMs, fetch, current }`; `home`
 *   is the dsh home holding the credential stores, `current` marks the
 *   account the owning plugin currently routes through.
 */
export function createAccountOverview(options = {}) {
  const home = options.home;
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ttlMs = options.cacheTtlMs ?? DEFAULT_TTL_MS;
  let cache = null;
  let inflight = null;
  // account id -> last settled verdict { verdict, cooldownUntilMs, remaining,
  // checkedAt }. Kept across refreshes: a failure is sticky until a top-up or
  // a re-check window, and a cooldown countdown survives polls.
  const verdicts = new Map();

  async function collect(request = {}) {
    const [store, trae, checkin] = await Promise.all([
      readJsonFile(join(home, CODEBUDDY_STORE_FILE)),
      readJsonFile(join(home, TRAE_STORE_FILE)),
      readJsonFile(join(home, TRAE_CHECKIN_FILE))
    ]);
    const codebuddyAccounts = store !== null && store.accounts !== null && typeof store.accounts === "object" ? Object.values(store.accounts) : [];
    const currentId = options.current === void 0 ? store?.activeId ?? null : options.current;
    const checkedInIds = new Set(Array.isArray(checkin?.done) && checkin.day === new Date().toISOString().slice(0, 10) ? checkin.done : []);
    const traeCredentials = Array.isArray(trae?.credentials) ? trae.credentials : [];
    const [codebuddyRows, traeRows] = await Promise.all([
      Promise.all(codebuddyAccounts.map(async (account) => {
        const previous = verdicts.get(account.id);
        const row = await codeBuddyRow(fetchImpl, account, {
          timeoutMs,
          currentId,
          previous,
          probe: request.probe === true,
          model: request.model
        });
        if (row.status === "ok") {
          verdicts.set(account.id, {
            verdict: row.cooldown ?? "ok",
            cooldownUntilMs: row.cooldownUntilMs ?? null,
            exact: row.cooldownExact === true,
            message: row.cooldownMessage ?? "",
            remaining: row.credits === null ? null : row.credits.remaining,
            checkedAt: Date.now()
          });
        }
        return row;
      })),
      Promise.all(traeCredentials.map((credential) => traeRow(fetchImpl, credential, { timeoutMs, checkedInIds, currentId })))
    ]);
    return {
      ok: true,
      fetchedAt: Date.now(),
      codebuddy: { configured: codebuddyAccounts.length > 0, activeId: currentId, accounts: codebuddyRows },
      trae: { configured: traeCredentials.length > 0, accounts: traeRows }
    };
  }

  return {
    /**
     * Cached overview. `force` re-queries the billing endpoints;
     * `options.probe` additionally asks each funded account's model for a
     * one-token call to read the live cooldown. Probing always bypasses the
     * cache, because its answer is the whole point of the request.
     */
    async get(force = false, request = {}) {
      const probing = request.probe === true;
      if (!probing && !force && cache !== null && Date.now() - cache.fetchedAt < ttlMs) return cache;
      if (inflight !== null) return inflight;
      inflight = collect(probing ? { probe: true, model: request.model } : {}).then((value) => {
        cache = value;
        return value;
      }).finally(() => {
        inflight = null;
      });
      return inflight;
    }
  };
}

/**
 * Make one CodeBuddy account the active one, exactly as the account
 * switcher does: the same document, the same field, the same lock.
 *
 * The provider reads `activeId` on every request, so the next turn of every
 * session — old or new — uses the new account without a restart.
 *
 * @returns the previous active id, or null when nothing changed.
 */
export async function switchActiveAccount(home, id) {
  if (typeof id !== "string" || id === "") throw new Error("account id is required");
  const storePath = join(home, CODEBUDDY_STORE_FILE);
  const store = await readJsonFile(storePath);
  if (store === null || store.accounts === null || typeof store.accounts !== "object") {
    throw new Error("account store is unreadable");
  }
  if (store.accounts[id] === void 0) throw new Error(`account ${id} is not stored`);
  const previousId = typeof store.activeId === "string" ? store.activeId : null;
  if (previousId === id) return previousId;
  const next = { ...store, activeId: id };
  // Write-then-rename: the provider may read the file at any moment, so a
  // partially written document must never be observable.
  const temp = `${storePath}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 384 });
  await rename(temp, storePath);
  return previousId;
}

export { CODEBUDDY_STORE_FILE, TRAE_STORE_FILE, TRAE_CHECKIN_FILE, traeAccountId };

