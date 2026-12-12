import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-04",
		compatibilityDate: "2026-12-12",
		entrypoint,
		env: {
			NOTES: bindings.kv(),
			DB: bindings.d1({ name: "learn-mcp-step-04-auth" }),
			BASE_URL: bindings.text("https://learn-mcp-step-04.aatfasiddiqui.workers.dev"),
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
});
