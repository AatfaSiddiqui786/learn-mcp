import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

// One stateless MCP request (spec 2026-07-28: no session, each request carries _meta).
function call(id: number, method: string, params: Record<string, unknown>, name?: string) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		accept: "application/json, text/event-stream",
		"mcp-protocol-version": "2026-07-28",
		"mcp-method": method,
	};
	if (name) headers["mcp-name"] = name;
	return new Request("https://example.com/mcp", {
		method: "POST",
		headers,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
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
	});
}

async function result(res: Response) {
	const raw = await res.text();
	const json = raw.trim().startsWith("{") ? raw : (raw.split("\n").find((l) => l.startsWith("data:")) ?? "").slice(5);
	return JSON.parse(json).result;
}

let n = 0;
const tool = async (name: string, args: Record<string, unknown>) =>
	result(await exports.default.fetch(call(++n, "tools/call", { name, arguments: args }, name)));

it("lists the four notes tools with the right annotations", async () => {
	const r = await result(await exports.default.fetch(call(++n, "tools/list", {})));
	const names = r.tools.map((t: { name: string }) => t.name).sort();
	expect(names).toEqual(["create_note", "delete_note", "get_note", "list_notes"]);
	const del = r.tools.find((t: { name: string }) => t.name === "delete_note");
	expect(del.annotations.destructiveHint).toBe(true);
	const list = r.tools.find((t: { name: string }) => t.name === "list_notes");
	expect(list.annotations.readOnlyHint).toBe(true);
});

it("creates, reads, lists, filters and deletes a note", async () => {
	const created = await tool("create_note", { title: "Call Ahmed", body: "Send price list", tags: ["sales"] });
	const id = created.structuredContent.note.id as string;
	expect((await tool("get_note", { id })).structuredContent.note.body).toBe("Send price list");
	const bySales = await tool("list_notes", { tag: "sales" });
	expect(bySales.structuredContent.notes.some((x: { id: string }) => x.id === id)).toBe(true);
	const byOther = await tool("list_notes", { tag: "nothing" });
	expect(byOther.structuredContent.notes.some((x: { id: string }) => x.id === id)).toBe(false);
	expect((await tool("delete_note", { id })).structuredContent.deleted).toBe(true);
	expect((await tool("get_note", { id })).isError).toBe(true);
});

it("returns recoverable errors that say what to do next", async () => {
	const r = await tool("get_note", { id: "nope" });
	expect(r.isError).toBe(true);
	expect(r.content[0].text).toContain("list_notes");
	const d = await tool("delete_note", { id: "nope" });
	expect(d.isError).toBe(true);
});

it("rejects invalid input (empty title)", async () => {
	const res = await exports.default.fetch(
		call(++n, "tools/call", { name: "create_note", arguments: { title: "", body: "x" } }, "create_note"),
	);
	const raw = await res.text();
	expect(raw.toLowerCase()).toMatch(/error|invalid|too_small|at least/);
});

it("serves notes as resources (note://{id}) and a summarize_notes prompt", async () => {
	const created = await tool("create_note", { title: "Resource demo", body: "Hello resource", tags: ["demo"] });
	const id = created.structuredContent.note.id as string;
	const list = await result(await exports.default.fetch(call(++n, "resources/list", {})));
	expect(list.resources.some((r: { uri: string }) => r.uri === `note://${id}`)).toBe(true);
	const rr = await exports.default.fetch(call(++n, "resources/read", { uri: `note://${id}` }, `note://${id}`));
	const read = await result(rr);
	expect(read.contents[0].text).toContain("Hello resource");
	const prompt = await result(
		await exports.default.fetch(call(++n, "prompts/get", { name: "summarize_notes", arguments: { tag: "demo" } }, "summarize_notes")),
	);
	expect(prompt.messages[0].content.text).toContain("Hello resource");
});
