import { env } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import { seed } from "./helpers.ts";
import type { Principal } from "../src/principal.ts";
import { Forbidden, resolvePrincipal } from "../src/principal.ts";
import { makeEnvelope, tenantKey, tenantObjectName } from "../src/tenant.ts";

const A = "org-t7a";
const B = "org-t7b";
await seed(A, [{ id: "zara", role: "admin" }]);
await seed(B, [{ id: "bilal", role: "admin" }]);

it("tenantKey and tenantObjectName are scoped to the company, never collide across companies", () => {
	const za: Principal = { userId: "zara", orgId: A, role: "admin" };
	const bi: Principal = { userId: "bilal", orgId: B, role: "admin" };
	expect(tenantKey(za, "settings")).toBe(`org:${A}:settings`);
	expect(tenantKey(bi, "settings")).toBe(`org:${B}:settings`);
	expect(tenantKey(za, "settings")).not.toBe(tenantKey(bi, "settings"));
	expect(tenantObjectName(za, "cart")).toBe(`org:${A}:cart`);
});

it("a tenant envelope carries orgId and userId for later re-checking, never trusted on its own", () => {
	const za: Principal = { userId: "zara", orgId: A, role: "admin" };
	const env1 = makeEnvelope(za, "req-1");
	expect(env1).toEqual({ orgId: A, userId: "zara", requestId: "req-1" });
});

it("a REMOVED member's token is refused on the very next request, not just demoted", async () => {
	const claims = { sub: "zara", org_id: A };
	expect((await resolvePrincipal(env.DB, claims)).role).toBe("admin");
	await env.DB.prepare("DELETE FROM member WHERE userId='zara' AND organizationId=?").bind(A).run();
	await expect(resolvePrincipal(env.DB, claims)).rejects.toBeInstanceOf(Forbidden);
	// restore for any other test that might reuse this seed
	await env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, 'admin', ?)")
		.bind("zara-member-restore", A, "zara", new Date().toISOString())
		.run();
});

it("switching orgId in the claims to a company you don't belong to is refused, not honored", async () => {
	await expect(resolvePrincipal(env.DB, { sub: "bilal", org_id: A })).rejects.toBeInstanceOf(Forbidden);
});
