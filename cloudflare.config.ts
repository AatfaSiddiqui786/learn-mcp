import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-05",
		compatibilityDate: "2026-12-12",
		// pg (node-postgres) needs the Node.js compatibility layer to open a TCP connection.
		compatibilityFlags: ["nodejs_compat"],
		entrypoint,
		env: {
			// Auth data stays in D1 (step 4). Business data lives in Neon Postgres.
			DB: bindings.d1({ name: "learn-mcp-step-05-auth" }),
			BASE_URL: bindings.text("https://learn-mcp-step-05.aatfasiddiqui.workers.dev"),
			BETTER_AUTH_SECRET: bindings.secret(),
			DATABASE_URL: bindings.secret(),
		},
	},
});
