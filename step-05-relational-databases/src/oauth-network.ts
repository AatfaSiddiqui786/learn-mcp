// CIMD (Client ID Metadata Documents): a client's "client_id" is an https URL and the
// server downloads a small JSON file from it. That is a server-side request to a URL a
// stranger chose (SSRF risk), so this transport is deliberately strict:
//  - https only, default port, no user:pass in the URL
//  - no IP-address hosts and no local/internal-looking names
//  - redirects are REFUSED (a 3xx would be a way to bounce us to an internal address),
//    except 304 Not Modified, which is a normal cache answer and has no redirect target
//  - short timeout and a size cap
// Cloudflare Workers cannot pin a resolved IP address (unlike Node). Workers also cannot
// reach private networks, which is the second layer of protection; see NOTES.md.
const MAX_BYTES = 64 * 1024;
const BLOCKED_SUFFIXES = [".local", ".localhost", ".internal", ".lan", ".home", ".corp", ".test", ".invalid"];

export function assertPublicHttpsUrl(input: string | URL): URL {
	const url = new URL(typeof input === "string" ? input : input.toString());
	if (url.protocol !== "https:") throw new Error("metadata URL must be https");
	if (url.username || url.password) throw new Error("metadata URL must not contain credentials");
	if (url.port && url.port !== "443") throw new Error("metadata URL must use the default https port");
	const host = url.hostname.toLowerCase().replace(/\.$/, "");
	if (!host.includes(".")) throw new Error("metadata host must be a public domain name");
	if (host.startsWith("[") || /^[0-9.]+$/.test(host) || host.includes(":")) throw new Error("IP address hosts are not allowed");
	if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) throw new Error("local host names are not allowed");
	return url;
}

export async function fetchClientMetadataResource(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	const raw = input instanceof Request ? input.url : input;
	const url = assertPublicHttpsUrl(raw as string | URL);
	const res = await fetch(url, {
		method: "GET",
		headers: { accept: "application/json", ...((init?.headers as Record<string, string>) ?? {}) },
		redirect: "manual",
		signal: AbortSignal.timeout(5000),
	});
	// Workers reports a refused redirect as a normal response with a 3xx status.
	if (res.status >= 300 && res.status < 400 && res.status !== 304) {
		await res.body?.cancel();
		throw new Error(`redirects are not allowed (got ${res.status})`);
	}
	const len = Number(res.headers.get("content-length") ?? 0);
	if (len > MAX_BYTES) {
		await res.body?.cancel();
		throw new Error("metadata document too large");
	}
	const buf = await res.arrayBuffer();
	if (buf.byteLength > MAX_BYTES) throw new Error("metadata document too large");
	return new Response(res.status === 304 ? null : buf, { status: res.status, headers: res.headers });
}
