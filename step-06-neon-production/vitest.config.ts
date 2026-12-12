import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	// test-db/ needs a real Postgres in plain Node, so it has its own config (npm run test:db).
	test: {
		testTimeout: 20000, exclude: ["test-db/**", "node_modules/**"] },
	plugins: [
		cloudflareTest({
			config: true,
			// A throwaway secret ONLY for tests (the real one is set with the dashboard / `cf workers secrets`).
			miniflare: { bindings: { BETTER_AUTH_SECRET: "test-only-secret-0123456789-abcdefghijklmnop" } },
		}),
	],
});
