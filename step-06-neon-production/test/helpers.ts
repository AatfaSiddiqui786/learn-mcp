import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { buildServer } from "../src/index.ts";
import { ensureSchema } from "../src/schema.ts";
import type { Principal } from "../src/principal.ts";

// Builds a tiny company: users + a company + memberships, straight into the test database.
export async function seed(orgId: string, members: { id: string; role: "admin" | "member" }[]) {
	await ensureSchema(env.DB);
	const now = new Date().toISOString();
	await env.DB.prepare("INSERT OR IGNORE INTO organization (id,name,slug,createdAt) VALUES (?,?,?,?)")
		.bind(orgId, `Company ${orgId}`, `slug-${orgId}`, now)
		.run();
	for (const m of members) {
		await env.DB.prepare('INSERT OR IGNORE INTO "user" (id,name,email,emailVerified,createdAt,updatedAt) VALUES (?,?,?,0,?,?)')
			.bind(m.id, `Name ${m.id}`, `${m.id}@example.com`, now, now)
			.run();
		await env.DB.prepare("INSERT OR IGNORE INTO member (id,organizationId,userId,role,createdAt) VALUES (?,?,?,?,?)")
			.bind(`m-${orgId}-${m.id}`, orgId, m.id, m.role, now)
			.run();
	}
}

// These Workers-runtime tests only touch the D1 membership data; the sales database is tested in test-db/.
const noBusinessDb = (() => {
	throw new Error("the business database is not used in this test");
}) as never;

let n = 0;
// One stateless MCP request AS a given (already verified) person.
export async function callAs(p: Principal, method: string, params: Record<string, unknown>, name?: string) {
	const handler = createMcpHandler(() => buildServer(p, noBusinessDb), { route: "/mcp", legacy: "reject" });
	const headers: Record<string, string> = {
		"content-type": "application/json",
		accept: "application/json, text/event-stream",
		"mcp-protocol-version": "2026-07-28",
		"mcp-method": method,
	};
	if (name) headers["mcp-name"] = name;
	const res = await handler(
		new Request("https://example.com/mcp", {
			method: "POST",
			headers,
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: ++n,
				method,
				params: {
					...params,
					_meta: {
						"io.modelcontextprotocol/protocolVersion": "2026-07-28",
						"io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
						"io.modelcontextprotocol/clientCapabilities": {},
					},
				},
			}),
		}),
		env,
		{ waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext,
	);
	const raw = await res.text();
	const json = raw.trim().startsWith("{") ? raw : (raw.split("\n").find((l) => l.startsWith("data:")) ?? "").slice(5);
	return JSON.parse(json).result;
}
export const toolAs = (p: Principal, name: string, args: Record<string, unknown> = {}) =>
	callAs(p, "tools/call", { name, arguments: args }, name);
