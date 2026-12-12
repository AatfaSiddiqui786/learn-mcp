import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

it("/mcp without a token answers 401 with a discovery challenge", async () => {
	const res = await exports.default.fetch(
		new Request("https://example.com/mcp", {
			method: "POST",
			headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-method": "tools/list" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
		}),
	);
	expect(res.status).toBe(401);
	expect(res.headers.get("www-authenticate") ?? "").toContain("resource_metadata");
});

it("/mcp rejects a made-up bearer token", async () => {
	const res = await exports.default.fetch(
		new Request("https://example.com/mcp", {
			method: "POST",
			headers: { authorization: "Bearer not-a-real-token", "content-type": "application/json", "mcp-method": "tools/list" },
			body: "{}",
		}),
	);
	expect(res.status).toBe(401);
});

it("/mcp is POST only", async () => {
	expect((await exports.default.fetch(new Request("https://example.com/mcp"))).status).toBe(405);
});

it("publishes protected-resource metadata for the MCP endpoint", async () => {
	const res = await exports.default.fetch(new Request("https://example.com/.well-known/oauth-protected-resource/mcp"));
	expect(res.status).toBe(200);
	const body = (await res.json()) as { resource: string };
	expect(body.resource).toMatch(/\/mcp$/);
});
