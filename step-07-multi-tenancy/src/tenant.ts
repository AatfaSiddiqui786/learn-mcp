// Step 7: tenant-scoped helpers every later step (keys, Durable Objects, queue messages,
// Workflow runs, tasks, events) can reuse, so two companies never share a name or a channel.
//
// The company always comes from the verified Principal (see src/principal.ts), which itself
// re-reads the membership table on every request — never from a tool argument, and never
// cached across requests.

import type { Principal } from "./principal.ts";

// A KV (or any string-keyed store) key that starts with the company, so two companies can
// never collide on the same entry even if the rest of the key is identical.
// e.g. tenantKey(principal, "settings") -> "org:acme:settings"
export function tenantKey(p: Principal, ...parts: string[]): string {
	return ["org", p.orgId, ...parts].join(":");
}

// A Durable Object name scoped to the company, so one company's object can never be reached
// by guessing or reusing another company's name.
export function tenantObjectName(p: Principal, ...parts: string[]): string {
	return ["org", p.orgId, ...parts].join(":");
}

// What rides along with a queue message, a Workflow run, a scheduled task or an event, so the
// handler that eventually processes it can re-check membership instead of trusting the payload.
export type TenantEnvelope = {
	orgId: string;
	userId: string;
	requestId: string;
};

export function makeEnvelope(p: Principal, requestId: string): TenantEnvelope {
	return { orgId: p.orgId, userId: p.userId, requestId };
}
