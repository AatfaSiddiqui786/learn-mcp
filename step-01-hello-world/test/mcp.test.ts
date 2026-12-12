import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

// Builds one stateless MCP request. Since spec 2026-07-28 every request carries
// its own protocol version and client info in _meta: there is no session.
function toolCall(id: number, name: string, args: Record<string, unknown>) {
	return new Request("https://example.com/mcp", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			"mcp-protocol-version": "2026-07-28",
			"mcp-method": "tools/call",
			"mcp-name": name,
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method: "tools/call",
			params: {
				name,
				arguments: args,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": "2026-07-28",
					"io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});
}

async function textOf(res: Response): Promise<string> {
	const raw = await res.text();
	// The reply may be plain JSON or one SSE "data:" line.
	const json = raw.trim().startsWith("{")
		? raw
		: (raw.split("\n").find((l) => l.startsWith("data:")) ?? "").slice(5);
	return JSON.parse(json).result.content[0].text as string;
}

it("keeps no state between requests: 20 concurrent greets each get their own name", async () => {
	const names = Array.from({ length: 20 }, (_, i) => `Person${i}`);
	const replies = await Promise.all(
		names.map((n, i) => exports.default.fetch(toolCall(i + 1, "greet", { name: n }))),
	);
	const texts = await Promise.all(replies.map(textOf));
	texts.forEach((t, i) => expect(t).toContain(`Hello, ${names[i]}!`));
});

it("get_time returns a recoverable error for a bad timezone", async () => {
	const res = await exports.default.fetch(toolCall(99, "get_time", { timezone: "Mars/Olympus" }));
	expect(await textOf(res)).toContain("Unknown timezone");
});

it("get_time works for Asia/Karachi", async () => {
	const res = await exports.default.fetch(toolCall(100, "get_time", { timezone: "Asia/Karachi" }));
	expect(await textOf(res)).toContain("Asia/Karachi");
});
