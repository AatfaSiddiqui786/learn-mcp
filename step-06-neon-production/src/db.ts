import type { Client } from "pg";

// The one thing the business code needs from a database connection.
// A real pg Client (in the Worker AND in the tests) satisfies it.
export interface Queryable {
	query<R extends Record<string, unknown> = Record<string, unknown>>(
		text: string,
		values?: unknown[],
	): Promise<{ rows: R[]; rowCount: number | null }>;
}

// Open one Neon connection for the length of ONE request, then close it.
// The error listener is required: without it a dropped connection becomes an
// unhandled 'error' event and crashes the whole request instead of being logged.
export async function withClient<T>(connectionString: string, fn: (c: Client) => Promise<T>): Promise<T> {
	// pg is loaded only when a business tool really needs it, so sign-in and token requests on the
	// free plan do not pay the CPU cost of loading it (they hit "Worker exceeded resource limits").
	const { Client } = await import("pg");
	const client = new Client({ connectionString, connectionTimeoutMillis: 10_000, statement_timeout: 15_000 });
	client.on("error", (err) => console.error("postgres connection error:", err.message));
	await client.connect();
	try {
		return await fn(client);
	} finally {
		await client.end().catch(() => {});
	}
}

// Every business call goes through this. It opens one connection, starts a transaction, sets
// app.org_id for THIS transaction only (set_config's third argument, true, means "local": the
// setting disappears at COMMIT/ROLLBACK and can never leak into a pooled connection's next use),
// and only then runs the caller's queries. Every RLS policy in migration 0006 reads this setting,
// so a tool can never see or write another company's rows, even if its own SQL forgot a WHERE.
export async function forTenant<T>(connectionString: string, orgId: string, fn: (c: Queryable) => Promise<T>): Promise<T> {
	return withClient(connectionString, async (client) => {
		await client.query("BEGIN");
		try {
			await client.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
			const result = await fn(client);
			await client.query("COMMIT");
			return result;
		} catch (err) {
			await client.query("ROLLBACK").catch(() => {});
			throw err;
		}
	});
}
