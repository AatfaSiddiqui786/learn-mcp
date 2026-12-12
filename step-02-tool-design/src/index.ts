import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { NoteSchema, createNote, deleteNote, getNote, listNotes } from "./notes.ts";

// Helper: every tool returns a short text summary AND structured content.
function ok<T extends Record<string, unknown>>(text: string, structured: T) {
	return { content: [{ type: "text" as const, text }], structuredContent: structured };
}
// Helper: a recoverable error tells the model what to do next instead of throwing.
function fail(text: string) {
	return { isError: true, content: [{ type: "text" as const, text }] };
}

// Factory: runs on EVERY request and builds a brand-new McpServer.
function buildServer(): McpServer {
	const server = new McpServer({ name: "learn-mcp-step-02", version: "2.0.0" });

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
			const notes = await listNotes(tag);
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
			inputSchema: z.object({ id: z.string().min(1).describe("The note id, from list_notes or create_note") }),
			outputSchema: z.object({ note: NoteSchema }),
			annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ id }) => {
			const note = await getNote(id);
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
			const note = await createNote(input);
			return ok(`Saved note "${note.title}" (id: ${note.id}).`, { note });
		},
	);

	server.registerTool(
		"delete_note",
		{
			title: "Delete a note",
			description:
				"Permanently delete one note by id. Use this only when the user clearly asks to delete or remove a note. This cannot be undone, so confirm the right note first with get_note if unsure.",
			inputSchema: z.object({ id: z.string().min(1).describe("The id of the note to delete") }),
			outputSchema: z.object({ deleted: z.boolean(), id: z.string() }),
			annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ id }) => {
			const deleted = await deleteNote(id);
			if (!deleted) return fail(`No note with id "${id}", nothing was deleted. Call list_notes to see the valid ids.`);
			return ok(`Deleted note ${id}.`, { deleted: true, id });
		},
	);

	return server;
}

// Created ONCE at module level: it holds no request data.
const handler = createMcpHandler(buildServer, { route: "/mcp" });

export default {
	async fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname === "/mcp") return handler(request, env, ctx);
		return new Response("learn-mcp step 02: MCP server is at /mcp\n", { status: 200 });
	},
} satisfies ExportedHandler;
