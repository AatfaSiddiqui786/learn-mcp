import { env } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import { seed, toolAs } from "./helpers.ts";
import type { Principal } from "../src/notes.ts";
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
const bella: Principal = { userId: "bella", orgId: B, role: "admin" };

it("two users in the SAME company cannot see each other's notes", async () => {
	const made = await toolAs(alice, "create_note", { title: "Alice private", body: "salary plan", tags: [] });
	const id = made.structuredContent.note.id as string;
	// Amir is in the same company but must not list, read or delete Alice's note.
	const list = await toolAs(amir, "list_notes");
	expect(list.structuredContent.notes.some((n: { id: string }) => n.id === id)).toBe(false);
	expect((await toolAs(amir, "get_note", { id })).isError).toBe(true);
	expect((await toolAs(amir, "delete_note", { id })).isError).toBe(true);
	// ... and Alice's note is still there.
	expect((await toolAs(alice, "get_note", { id })).structuredContent.note.body).toBe("salary plan");
});

it("a user in ANOTHER company cannot see the note either", async () => {
	const made = await toolAs(alice, "create_note", { title: "Company A secret", body: "launch date", tags: ["x"] });
	const id = made.structuredContent.note.id as string;
	expect((await toolAs(bella, "get_note", { id })).isError).toBe(true);
	expect((await toolAs(bella, "list_notes")).structuredContent.notes).toEqual([]);
});

it("a crafted note id cannot climb out of the caller's own key prefix", async () => {
	const made = await toolAs(alice, "create_note", { title: "t", body: "b", tags: [] });
	const id = made.structuredContent.note.id as string;
	const evil = `${id}:../../org:${A}:user:alice:note:${id}`;
	// Rejected by input validation (the id may not contain ':'), so the call never reaches storage.
	const res = await toolAs(bella, "get_note", { id: evil });
	expect(res.isError).toBe(true);
	expect(JSON.stringify(res)).not.toContain("Company A");
});

it("keys really are org:<orgId>:user:<userId>:note:<id>", async () => {
	const made = await toolAs(bella, "create_note", { title: "k", body: "k", tags: [] });
	const id = made.structuredContent.note.id as string;
	expect(await env.NOTES.get(`org:${B}:user:bella:note:${id}`)).not.toBeNull();
});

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
