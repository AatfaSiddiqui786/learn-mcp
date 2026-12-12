import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { z } from "zod";
import { createAuth } from "./auth.ts";
import { ensureSchema } from "./schema.ts";
import { consentPage, signInPage } from "./pages.ts";
import { Forbidden, listMembers, resolvePrincipal, type Principal } from "./principal.ts";
import { withClient, type Queryable } from "./db.ts";
import { runMigrations } from "./migrate.ts";
import { AnswerInput, CompareInput, answerBusinessQuestion, compareDesigns, describeSchema, provisionCompany } from "./business.ts";

// Helper: every tool returns a short text summary AND structured content.
function ok<T extends Record<string, unknown>>(text: string, structured: T) {
	return { content: [{ type: "text" as const, text }], structuredContent: structured };
}
// Helper: a recoverable error tells the model what to do next instead of throwing.
function fail(text: string) {
	return { isError: true, content: [{ type: "text" as const, text }] };
}

// How a tool reaches the business database: one short-lived Neon connection per call.
export type RunDb = <T>(fn: (db: Queryable) => Promise<T>) => Promise<T>;

// Factory: runs on EVERY request and builds a brand-new McpServer for THIS caller.
export function buildServer(p: Principal, runDb: RunDb): McpServer {
	const server = new McpServer({ name: "learn-mcp-step-05", version: "5.0.0" });

	server.registerTool(
		"describe_schema",
		{
			title: "Describe the sales database",
			description:
				"Show the sales database design: every table with its columns, primary keys, foreign keys and checks. Includes the messy staging.flat_sales spreadsheet and the normalized tables (customers, categories, products, orders, order_items). Use this first when the user asks how the data is organised, or to explain 1NF, 2NF and 3NF with real tables.",
			inputSchema: z.object({}),
			outputSchema: z.object({
				tables: z.array(
					z.object({
						schema: z.string(),
						table: z.string(),
						columns: z.array(z.object({ name: z.string(), type: z.string(), nullable: z.boolean() })),
						constraints: z.array(z.string()),
					}),
				),
			}),
			annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
		},
		async () => {
			const tables = await runDb((db) => describeSchema(db));
			const text = tables
				.map((t) => `${t.schema}.${t.table}(${t.columns.map((c) => c.name).join(", ")})\n  ${t.constraints.join("\n  ")}`)
				.join("\n\n");
			return ok(text, { tables });
		},
	);

	server.registerTool(
		"answer_business_question",
		{
			title: "Answer a business question",
			description:
				"Answer one named question about THIS company's sales from the normalized tables: monthly_revenue, orders_per_month, top_products, slowest_products, best_customers, repeat_customers, revenue_by_category, revenue_by_city, average_order_value, price_changes. Pick the closest name; you cannot send SQL. For ranking questions set limit (default 5). Amounts are in rupees.",
			inputSchema: AnswerInput,
			outputSchema: z.object({ question: z.string(), title: z.string(), rows: z.array(z.record(z.string(), z.unknown())) }),
			annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ question, limit }) => {
			const r = await runDb((db) => answerBusinessQuestion(db, p.orgId, question, limit));
			const text = `${r.title}\n` + (r.rows.length ? r.rows.map((x) => JSON.stringify(x)).join("\n") : "No rows.");
			return ok(text, r);
		},
	);

	server.registerTool(
		"compare_designs",
		{
			title: "Compare the flat sheet with the normalized design",
			description:
				"Run the SAME question on the old flat spreadsheet (staging.flat_sales) and on this company's normalized tables, and list the anomalies the flat design causes (a customer with two cities, two products in one cell, prices repeated on every row). Use this when the user asks why normalization matters or why the spreadsheet gave odd answers. The spreadsheet is a shared sample, not company data.",
			inputSchema: CompareInput,
			outputSchema: z.object({
				question: z.string(),
				title: z.string(),
				flat_design_result: z.array(z.record(z.string(), z.unknown())),
				normalized_design_result: z.array(z.record(z.string(), z.unknown())),
				anomalies: z.array(z.string()),
			}),
			annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ question }) => {
			const r = await runDb((db) => compareDesigns(db, p.orgId, question));
			const text = `${r.title}\nFLAT: ${JSON.stringify(r.flat_design_result)}\nNORMALIZED: ${JSON.stringify(r.normalized_design_result)}\n${r.anomalies.join("\n")}`;
			return ok(text, r);
		},
	);

	server.registerTool(
		"list_company_members",
		{
			title: "List company members",
			description:
				"List everyone in the caller's company with their role. ADMIN ONLY: members get a 403 error. Use this when an admin asks who is in the company or who has which role.",
			inputSchema: z.object({}),
			outputSchema: z.object({
				members: z.array(z.object({ id: z.string(), name: z.string(), email: z.string(), role: z.string() })),
			}),
			annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
		},
		async () => {
			try {
				const members = await listMembers(env.DB, p);
				return ok(members.map((m) => `- ${m.name} <${m.email}> (${m.role})`).join("\n"), { members });
			} catch (e) {
				if (e instanceof Forbidden) return fail(e.message);
				throw e;
			}
		},
	);

	return server;
}

// Once per Worker instance: apply any new migrations, and (once per company) copy the sample
// sales data into the caller's own company so their account has something to explore.
let migrated: Promise<void> | undefined;
const provisioned = new Set<string>();
async function ensureBusinessDb(url: string, orgId: string): Promise<void> {
	migrated ??= withClient(url, async (db) => {
		await runMigrations(db);
	}).catch((err) => {
		migrated = undefined;
		throw err;
	});
	await migrated;
	if (!provisioned.has(orgId)) {
		await withClient(url, (db) => provisionCompany(db, orgId));
		provisioned.add(orgId);
	}
}

let cachedAuth: ReturnType<typeof createAuth> | undefined;

// Everything below runs on EVERY request; nothing about a caller lives in module scope.
export default {
	async fetch(request: Request, _env: unknown, ctx: ExecutionContext): Promise<Response> {
		try {
			return await handle(request, ctx);
		} catch (err) {
			console.error("unhandled:", err);
			return new Response("DIAG " + String((err as Error)?.stack ?? err).slice(0, 900), { status: 500 });
		}
	},
} satisfies ExportedHandler;

async function handle(request: Request, ctx: ExecutionContext): Promise<Response> {
	{
		const url = new URL(request.url);
		const e = env as unknown as { DB: D1Database; BETTER_AUTH_SECRET: string; BASE_URL: string; DATABASE_URL: string };
		await ensureSchema(e.DB);
		// Building Better Auth costs several ms of CPU (the free plan allows 10 ms), so build it once per
		// Worker instance. It holds no caller data: every request still carries its own token.
		const auth = (cachedAuth ??= createAuth(e));

		// Sign-in and consent pages (opened in the browser during the connect flow).
		if (request.method === "GET" && url.pathname === "/sign-in") return signInPage();
		if (request.method === "GET" && url.pathname === "/consent") return consentPage();

		// Better Auth: OAuth endpoints, sign-in/up, JWKS and the /.well-known discovery documents.
		if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/.well-known/")) {
			return auth.handler(request);
		}

		// The MCP endpoint: POST only, and only with a valid access token for THIS server.
		if (url.pathname === "/mcp") {
			if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
			const guarded = requireMcpAuth(
				auth,
				async (req, claims) => {
					let principal: Principal;
					try {
						principal = await resolvePrincipal(e.DB, claims as Record<string, unknown>);
					} catch (err) {
						if (err instanceof Forbidden) return new Response(err.message, { status: 403 });
						throw err;
					}
					const runDb: RunDb = (fn) => withClient(e.DATABASE_URL, fn);
					try {
						await ensureBusinessDb(e.DATABASE_URL, principal.orgId);
					} catch (err) {
						console.error("business database is not ready:", (err as Error).message);
						return new Response("The sales database is not reachable right now. Try again in a minute.", { status: 503 });
					}
					const handler = createMcpHandler(() => buildServer(principal, runDb), { route: "/mcp", legacy: "reject" });
					return handler(req, env, ctx);
				},
				{ resource: `${e.BASE_URL}/mcp` },
			);
			return guarded(request);
		}
		return new Response("learn-mcp step 05: MCP server is at /mcp\n", { status: 200 });
	}
}
