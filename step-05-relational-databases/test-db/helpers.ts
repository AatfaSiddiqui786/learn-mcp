import pg from "pg";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const MIGRATION_DIR = join(import.meta.dirname, "..", "db", "migrations");
export const migrationFiles = () =>
	readdirSync(MIGRATION_DIR).filter((f) => f.endsWith(".sql")).sort().map((name) => ({ name, sql: readFileSync(join(MIGRATION_DIR, name), "utf8") }));

const ADMIN_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/postgres";

// Make a brand-new empty database for ONE test file, and drop it afterwards.
export async function freshDatabase() {
	const name = `s5_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
	const admin = new pg.Client({ connectionString: ADMIN_URL });
	await admin.connect();
	await admin.query(`CREATE DATABASE ${name}`);
	await admin.end();
	const u = new URL(ADMIN_URL);
	u.pathname = `/${name}`;
	const client = new pg.Client({ connectionString: u.toString() });
	client.on("error", () => {});
	await client.connect();
	return {
		client,
		name,
		async drop() {
			await client.end();
			const a = new pg.Client({ connectionString: ADMIN_URL });
			await a.connect();
			await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
			await a.end();
		},
	};
}
