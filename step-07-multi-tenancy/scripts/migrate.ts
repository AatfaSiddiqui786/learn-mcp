// Apply db/migrations/*.sql to the database in DATABASE_URL, in order, once each.
// Usage:  DATABASE_URL=postgres://... npm run migrate
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { runMigrations } from "../src/migrate-runner.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL (it is the Neon connection string; never commit it).");
const dir = join(import.meta.dirname, "..", "db", "migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((name) => ({ name, sql: readFileSync(join(dir, name), "utf8") }));

const client = new pg.Client({ connectionString: url });
client.on("error", (e) => console.error("connection error:", e.message));
await client.connect();
try {
	const applied = await runMigrations(client, files);
	console.log(applied.length ? `applied: ${applied.join(", ")}` : "already up to date");
} finally {
	await client.end();
}
