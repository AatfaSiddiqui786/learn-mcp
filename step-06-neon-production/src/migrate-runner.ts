import type { Queryable } from "./db.ts";

// Apply every migration that has not run yet, each inside its own transaction, and record it
// in schema_migrations. An advisory lock makes two requests (or two deploys) take turns.
// Returns the names it applied (empty when the database was already up to date).
export async function runMigrations(db: Queryable, migrations: { name: string; sql: string }[]): Promise<string[]> {
	await db.query("SELECT pg_advisory_lock(hashtextextended('learn-mcp-migrations', 0))");
	const applied: string[] = [];
	try {
		await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
		const done = new Set((await db.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
		for (const m of migrations) {
			if (done.has(m.name)) continue;
			await db.query("BEGIN");
			try {
				await db.query(m.sql);
				await db.query("INSERT INTO schema_migrations (name) VALUES ($1)", [m.name]);
				await db.query("COMMIT");
				applied.push(m.name);
			} catch (e) {
				await db.query("ROLLBACK").catch(() => {});
				throw new Error(`migration ${m.name} failed: ${(e as Error).message}`);
			}
		}
	} finally {
		await db.query("SELECT pg_advisory_unlock(hashtextextended('learn-mcp-migrations', 0))").catch(() => {});
	}
	return applied;
}
