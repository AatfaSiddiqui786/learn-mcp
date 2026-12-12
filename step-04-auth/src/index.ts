import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { z } from "zod";
import { createAuth } from "./auth.ts";
import { ensureSchema } from "./schema.ts";
import { consentPage, signInPage } from "./pages.ts";
import { Forbidden, listMembers, resolvePrincipal } from "./principal.ts";
import { NoteId, NoteSchema, createNote, deleteNote, getNote, listNotes, type Principal } from "./notes.ts";

// Helper: every tool returns a short text summary AND structured content.
function ok<T extends Record<string, unknown>>(text: string, structured: T) {
	return { content: [{ type: "text" as const, text }], structuredContent: structured };
}
// Helper: a recoverable error tells the model what to do next instead of throwing.
function fail(text: string) {
	return { isError: true, content: [{ type: "text" as const, text }] };
}

// Factory: runs on EVERY request and builds a brand-new McpServer.
export function buildServer(p: Principal): McpServer {
	const server = new McpServer({ name: "learn-mcp-step-04", version: "4.0.0" });

	server.registerTool(
		"list_notes",
		{
			title: "List notes",
			description:
				"List the user's saved notes (id, title, tags). Use this first when the user asks what notes they have, or to find a note before reading or deleting it. Optionally filter by one tag.",
			inputSchema: z.object({
				tag: z.string().min(1).max(40).optional().describe("Only return notes that have this tag, e.g. 'sales'"),
			}),
			outputSchema: z.object({ notes: z.array(NoteSchema) }),
			annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ tag }) => {
			const notes = await listNotes(p, tag);
			const text = notes.length
				? notes.map((n) => `- ${n.title} (id: ${n.id})`).join("\n")
				: "No notes found.";
			return ok(text, { notes });
		},
	);

	server.registerTool(
		"get_note",
		{
			title: "Read a note",
			description:
				"Read the full text of one note by its id. Use this when the user wants to see or quote a specific note. Get the id from list_notes if you do not have it.",
			inputSchema: z.object({ id: NoteId.describe("The note id, from list_notes or create_note") }),
			outputSchema: z.object({ note: NoteSchema }),
			annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ id }) => {
			const note = await getNote(p, id);
			if (!note) return fail(`No note with id "${id}". Call list_notes to see the valid ids.`);
			return ok(`${note.title}\n\n${note.body}`, { note });
		},
	);

	server.registerTool(
		"create_note",
		{
			title: "Create a note",
			description:
				"Save a new note for the user. Use this when the user asks to remember, jot down or save something. Returns the new note's id.",
			inputSchema: z.object({
				title: z.string().min(1).max(120).describe("Short title, e.g. 'Call with Ahmed'"),
				body: z.string().min(1).max(5000).describe("The note text"),
				tags: z.array(z.string().min(1).max(40)).max(10).default([]).describe("Optional labels, e.g. ['sales','urgent']"),
			}),
			outputSchema: z.object({ note: NoteSchema }),
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
		},
		async (input) => {
			const note = await createNote(p, input);
			return ok(`Saved note "${note.title}" (id: ${note.id}).`, { note });
		},
	);

	server.registerTool(
		"delete_note",
		{
			title: "Delete a note",
			description:
				"Permanently delete one note by id. Use this only when the user clearly asks to delete or remove a note. This cannot be undone, so confirm the right note first with get_note if unsure.",
			inputSchema: z.object({ id: NoteId.describe("The id of the note to delete") }),
			outputSchema: z.object({ deleted: z.boolean(), id: z.string() }),
			annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ id }) => {
			const deleted = await deleteNote(p, id);
			if (!deleted) return fail(`No note with id "${id}", nothing was deleted. Call list_notes to see the valid ids.`);
			return ok(`Deleted note ${id}.`, { deleted: true, id });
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

	// RESOURCE: every note is also readable as note://{id} (read-only context the
	// app can show or attach). The tools above stay, so the same data is reachable
	// as a tool, as a resource, and (below) through a prompt.
	server.registerResource(
		"note",
		new ResourceTemplate("note://{id}", {
			list: async () => ({
				resources: (await listNotes(p)).map((n) => ({
					uri: `note://${n.id}`,
					name: n.title,
					description: `Note with tags: ${n.tags.join(", ") || "none"}`,
					mimeType: "text/plain",
				})),
			}),
		}),
		{ title: "A saved note", description: "The full text of one saved note", mimeType: "text/plain" },
		async (uri, { id }) => {
			const note = await getNote(p, String(id));
			if (!note) throw new Error(`No note with id "${id}"`);
			return { contents: [{ uri: uri.href, mimeType: "text/plain", text: `${note.title}\n\n${note.body}` }] };
		},
	);

	// PROMPT: a ready-made request the USER picks (like a slash command).
	server.registerPrompt(
		"summarize_notes",
		{
			title: "Summarize my notes",
			description: "Ask the assistant to summarize the user's notes, optionally only those with one tag.",
			argsSchema: z.object({
				tag: z.string().min(1).max(40).optional().describe("Only summarize notes with this tag"),
			}),
		},
		async ({ tag }) => {
			const notes = await listNotes(p, tag);
			const body = notes.length
				? notes.map((n) => `## ${n.title}\n${n.body}`).join("\n\n")
				: "(There are no notes yet.)";
			return {
				messages: [
					{
						role: "user" as const,
						content: {
							type: "text" as const,
							text: `Summarize these notes${tag ? ` tagged "${tag}"` : ""} in a short bullet list, grouped by topic:\n\n${body}`,
						},
					},
				],
			};
		},
	);

	return server;
}

// Everything below runs on EVERY request; nothing about a caller lives in module scope.
export default {
	async fetch(request: Request, _env: unknown, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		const e = env as unknown as { DB: D1Database; BETTER_AUTH_SECRET: string; BASE_URL: string };
		await ensureSchema(e.DB);
		const auth = createAuth(e);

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
					const handler = createMcpHandler(() => buildServer(principal), { route: "/mcp", legacy: "reject" });
					return handler(req, env, ctx);
				},
				{ resource: `${e.BASE_URL}/mcp` },
			);
			return guarded(request);
		}
		return new Response("learn-mcp step 04: MCP server is at /mcp\n", { status: 200 });
	},
} satisfies ExportedHandler;
