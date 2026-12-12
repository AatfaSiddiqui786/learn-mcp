import type { Queryable } from "./db.ts";
import m0001 from "../db/migrations/0001_flat_sales.sql?raw";
import m0002 from "../db/migrations/0002_first_normal_form.sql?raw";
import m0003 from "../db/migrations/0003_second_normal_form.sql?raw";
import m0004 from "../db/migrations/0004_third_normal_form.sql?raw";
import m0005 from "../db/migrations/0005_seed_function.sql?raw";

// The numbered SQL files in db/migrations/, in order. Add a new file AND a new line here
// (a test fails if the folder and this list ever disagree).
export const MIGRATIONS: { name: string; sql: string }[] = [
	{ name: "0001_flat_sales.sql", sql: m0001 },
	{ name: "0002_first_normal_form.sql", sql: m0002 },
	{ name: "0003_second_normal_form.sql", sql: m0003 },
	{ name: "0004_third_normal_form.sql", sql: m0004 },
	{ name: "0005_seed_function.sql", sql: m0005 },
];

import { runMigrations as run } from "./migrate-runner.ts";
export const runMigrations = (db: Queryable, migrations = MIGRATIONS) => run(db, migrations);
