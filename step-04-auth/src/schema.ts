// The database tables Better Auth needs. migrations/0001_init.sql is the single source of
// truth (generated with `npx auth migrate` on a scratch SQLite file, see scripts/auth-cli.ts).
// `ensureSchema` runs it on a cold start; every statement is IF NOT EXISTS, so it is safe to repeat.
import initSql from "../migrations/0001_init.sql?raw";

const STATEMENTS = initSql
	.split(";\n")
	.map((s) => s.trim())
	.filter(Boolean);

let done: Promise<void> | undefined;
export function ensureSchema(db: D1Database): Promise<void> {
	done ??= (async () => {
		for (let i = 0; i < STATEMENTS.length; i += 20) {
			await db.batch(STATEMENTS.slice(i, i + 20).map((s) => db.prepare(s)));
		}
	})().catch((e) => {
		done = undefined;
		throw e;
	});
	return done;
}
