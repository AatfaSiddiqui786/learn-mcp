import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-06",
		compatibilityDate: "2026-12-12",
		// pg (node-postgres) needs the Node.js compatibility layer to open a TCP connection.
		compatibilityFlags: ["nodejs_compat"],
		entrypoint,
		env: {
			// Auth data stays in D1 (step 4). Business data lives in Neon Postgres, reached
			// through Hyperdrive so every request reuses a pooled connection instead of opening
			// a fresh one (which would blow the free-plan 10ms CPU budget).
			DB: bindings.d1({ name: "learn-mcp-step-06-auth" }),
			BASE_URL: bindings.text("https://learn-mcp-step-06.aatfasiddiqui.workers.dev"),
			BETTER_AUTH_SECRET: bindings.secret(),
			DATABASE_URL: bindings.secret(),
			// She must create this in the Cloudflare dashboard (Workers & Pages > Hyperdrive),
			// pasting her Neon connection string there, then give us the resulting config id.
			// HYPERDRIVE: bindings.hyperdrive({ id: "<paste Hyperdrive config id here>" }),
		},
	},
});
