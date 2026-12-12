// Scratch config used ONLY to print the database tables: `npx auth migrate` on a throwaway file.
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";

export const auth = betterAuth({
	baseURL: "https://example.com",
	secret: "scratch-secret-not-used-anywhere-0123456789",
	database: new DatabaseSync("/tmp/scratch-auth.db"),
	emailAndPassword: { enabled: true },
	plugins: [
		organization({ creatorRole: "admin", allowUserToCreateOrganization: false }),
		jwt({ disableSettingJwtHeader: true }),
		mcp({ loginPage: "/sign-in", consentPage: "/consent", resource: "https://example.com/mcp" }),
		cimd({ fetchClientMetadataResource: async () => new Response("{}"), metadataProfile: "mcp-2026-07-28" }),
	],
});
