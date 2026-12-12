import { Client } from "pg";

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
	const client = new Client({ connectionString, connectionTimeoutMillis: 10_000, statement_timeout: 15_000 });
	client.on("error", (err) => console.error("postgres connection error:", err.message));
	await client.connect();
	try {
		return await fn(client);
	} finally {
		await client.end().catch(() => {});
	}
}
