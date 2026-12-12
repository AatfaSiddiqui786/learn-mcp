import { defineConfig } from "vitest/config";

// Real-database tests. They run in plain Node (not the Workers runtime) against a real
// Postgres that the test run owns, so a wrong SQL statement fails here instead of in production.
// Needs TEST_DATABASE_URL, a Postgres server where the test user may create and drop databases.
export default defineConfig({
	test: { include: ["test-db/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 60_000, fileParallelism: false },
});
