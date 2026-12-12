import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Factory: runs on EVERY request and builds a brand-new McpServer.
// Nothing about a request is kept in module scope, so any copy of the Worker
// can answer any request (the 2026-07-28 spec has no sessions).
function buildServer(): McpServer {
	const server = new McpServer({ name: "learn-mcp-step-01", version: "1.0.0" });

	server.registerTool(
		"greet",
		{
			title: "Greet someone",
			description:
				"Say hello to a person by name. Use this when the user asks to greet, welcome or say hi to someone.",
			inputSchema: z.object({
				name: z.string().min(1).max(100).describe("The name of the person to greet, e.g. Ayesha"),
			}),
			annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ name }) => ({
			content: [{ type: "text", text: `Hello, ${name}! Welcome to Stockroom.` }],
		}),
	);

	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Get the current date and time, optionally in a given IANA timezone such as Asia/Karachi. Use this when the user asks what time or date it is.",
			inputSchema: z.object({
				timezone: z
					.string()
					.optional()
					.describe("IANA timezone name, e.g. Asia/Karachi or America/New_York. Defaults to UTC."),
			}),
			annotations: { readOnlyHint: true, idempotentHint: false, openWorldHint: false },
		},
		async ({ timezone }) => {
			const tz = timezone ?? "UTC";
			try {
				const text = new Intl.DateTimeFormat("en-GB", {
					dateStyle: "full",
					timeStyle: "long",
					timeZone: tz,
				}).format(new Date());
				return { content: [{ type: "text", text: `${text} (${tz})` }] };
			} catch {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Unknown timezone "${tz}". Use an IANA name such as Asia/Karachi or Europe/London.`,
						},
					],
				};
			}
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
		return new Response("learn-mcp step 01: MCP server is at /mcp\n", { status: 200 });
	},
} satisfies ExportedHandler;
