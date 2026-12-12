import { afterEach, expect, it, vi } from "vite-plus/test";
import { assertPublicHttpsUrl, fetchClientMetadataResource } from "../src/oauth-network.ts";

afterEach(() => vi.restoreAllMocks());
const URL_OK = "https://client.example.com/metadata.json";

it.each([301, 302, 303, 307, 308])("refuses a %i redirect", async (status) => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status, headers: { location: "https://169.254.169.254/" } }));
	await expect(fetchClientMetadataResource(URL_OK)).rejects.toThrow(/redirects are not allowed/);
});

it("allows 304 Not Modified (a cache answer, not a redirect)", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 304 }));
	expect((await fetchClientMetadataResource(URL_OK)).status).toBe(304);
});

it("passes redirect: manual so the runtime never follows a redirect", async () => {
	const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
	await fetchClientMetadataResource(URL_OK);
	expect(spy.mock.calls[0]?.[1]?.redirect).toBe("manual");
});

it("rejects a document that is too large", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("x".repeat(70_000), { status: 200 }));
	await expect(fetchClientMetadataResource(URL_OK)).rejects.toThrow(/too large/);
});

it.each([
	"http://client.example.com/m.json",
	"https://127.0.0.1/m.json",
	"https://169.254.169.254/latest",
	"https://[::1]/m.json",
	"https://localhost/m.json",
	"https://printer.local/m.json",
	"https://intranet/m.json",
	"https://user:pw@client.example.com/m.json",
	"https://client.example.com:8443/m.json",
])("refuses %s", (u) => {
	expect(() => assertPublicHttpsUrl(u)).toThrow();
});

it("accepts a normal public https URL", () => {
	expect(assertPublicHttpsUrl(URL_OK).hostname).toBe("client.example.com");
});
