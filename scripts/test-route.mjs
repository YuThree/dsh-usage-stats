/**
 * Route-level smoke test for the server half. Run with:
 *   node scripts/test-route.mjs
 *
 * `node --check` only validates syntax, so a registered route whose handler
 * identifier does not exist (or whose body throws before writing a response)
 * slips through. This mounts the plugin on a fake web server, lists the exact
 * routes, and invokes the /projects handler end to end.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "usg-route-home-"));
process.env.DSH_HOME = home;
const { apply, USAGE_PATH, PROVIDERS_PATH, BALANCE_PATH, SUBSCRIPTIONS_PATH, ACCOUNT_PATH, PROJECTS_PATH } = await import("../lib/index.js");

const report = { pass: 0, fail: 0 };
async function check(label, fn) {
	try {
		await fn();
		report.pass += 1;
		console.log(`  ok   ${label}`);
	} catch (error) {
		report.fail += 1;
		console.log(`  FAIL ${label}: ${error.message}`);
	}
}

const routes = new Map();
const ctx = {
	get: () => void 0,
	logger: { warn() {}, info() {}, error() {} },
	effect: (fn) => fn(),
	webServer: {
		register(route) {
			routes.set(route.path, route.handler);
			return () => {};
		}
	}
};
const deps = {
	accounts: { validate: async () => {}, providerViews: async () => [], refreshAll: async () => [] },
	disableBackgroundRefresh: true
};

function fakeRes() {
	return {
		status: 0,
		body: "",
		writeHead(status) { this.status = status; return this; },
		end(body) { this.body = body ?? ""; }
	};
}
const loopbackReq = (method = "GET") => ({ method, url: "/", socket: { remoteAddress: "127.0.0.1" }, headers: { host: "127.0.0.1:53547" } });

await apply(ctx, {}, deps);

await check("registers every documented exact route", () => {
	for (const path of [USAGE_PATH, PROVIDERS_PATH, BALANCE_PATH, SUBSCRIPTIONS_PATH, ACCOUNT_PATH, PROJECTS_PATH]) {
		assert.equal(typeof routes.get(path), "function", `${path} is not registered`);
	}
});

await check("GET /api/usage-stats/projects answers JSON without throwing", async () => {
	const res = fakeRes();
	await routes.get(PROJECTS_PATH)(loopbackReq(), res);
	assert.equal(res.status, 200, `status ${res.status}`);
	const payload = JSON.parse(res.body);
	assert.equal(payload.ok, true);
	assert.ok(Array.isArray(payload.projects), "projects array missing");
	assert.ok(Array.isArray(payload.sources), "sources array missing");
});

await check("non-GET requests are rejected by the loopback fence", async () => {
	const res = fakeRes();
	await routes.get(PROJECTS_PATH)(loopbackReq("POST"), res);
	assert.equal(res.status, 405);
	assert.equal(JSON.parse(res.body).ok, false);
});

rmSync(home, { recursive: true, force: true });
console.log(`\n${report.pass} passed, ${report.fail} failed`);
if (report.fail > 0) process.exit(1);
