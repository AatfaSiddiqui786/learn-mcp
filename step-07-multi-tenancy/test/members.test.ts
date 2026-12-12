import { env } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import { seed, toolAs } from "./helpers.ts";
import type { Principal } from "../src/principal.ts";
import { Forbidden, listMembers, resolvePrincipal } from "../src/principal.ts";

const A = "org-a";
const B = "org-b";
await seed(A, [
	{ id: "alice", role: "admin" },
	{ id: "amir", role: "member" },
]);
await seed(B, [{ id: "bella", role: "admin" }]);
const alice: Principal = { userId: "alice", orgId: A, role: "admin" };
const amir: Principal = { userId: "amir", orgId: A, role: "member" };

it("list_company_members works for an admin and returns only THEIR company", async () => {
	const res = await toolAs(alice, "list_company_members");
	const ids = res.structuredContent.members.map((m: { id: string }) => m.id).sort();
	expect(ids).toEqual(["alice", "amir"]);
});

it("list_company_members gives a 403-style error to a plain member", async () => {
	const res = await toolAs(amir, "list_company_members");
	expect(res.isError).toBe(true);
	expect(res.content[0].text).toContain("403");
});

it("the server offers the step-5 sales tools, the step-6 order tools and the members tool", async () => {
	const { callAs } = await import("./helpers.ts");
	const res = await callAs(alice, "tools/list", {});
	expect(res.tools.map((t: { name: string }) => t.name).sort()).toEqual([
		"answer_business_question",
		"compare_designs",
		"create_order",
		"describe_schema",
		"get_sales_summary",
		"list_company_members",
		"list_orders",
	]);
	const readOnly = ["answer_business_question", "compare_designs", "describe_schema", "list_orders", "get_sales_summary"];
	for (const t of res.tools.filter((t: { name: string }) => readOnly.includes(t.name))) expect(t.annotations.readOnlyHint).toBe(true);
});

it("role is read from the database on every request (demotion works at once)", async () => {
	const claims = { sub: "alice", org_id: A };
	expect((await resolvePrincipal(env.DB, claims)).role).toBe("admin");
	await env.DB.prepare("UPDATE member SET role='member' WHERE userId='alice' AND organizationId=?").bind(A).run();
	const demoted = await resolvePrincipal(env.DB, claims);
	expect(demoted.role).toBe("member");
	await expect(listMembers(env.DB, demoted)).rejects.toBeInstanceOf(Forbidden);
	await env.DB.prepare("UPDATE member SET role='admin' WHERE userId='alice' AND organizationId=?").bind(A).run();
});

it("a token for a company the user does not belong to is refused", async () => {
	await expect(resolvePrincipal(env.DB, { sub: "amir", org_id: B })).rejects.toBeInstanceOf(Forbidden);
	await expect(resolvePrincipal(env.DB, { sub: "amir" })).rejects.toBeInstanceOf(Forbidden);
});
