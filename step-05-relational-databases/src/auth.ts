import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "./oauth-network.ts";

export type AuthEnv = { DB: D1Database; BETTER_AUTH_SECRET: string; BASE_URL: string };

// The first company (membership) a user belongs to. At sign-in every person gets a
// personal company, so there is always one. Used ONLY to stamp the token when it is issued.
export async function firstOrgOf(db: D1Database, userId: string): Promise<string | null> {
	const row = await db
		.prepare("SELECT organizationId FROM member WHERE userId = ? ORDER BY createdAt ASC LIMIT 1")
		.bind(userId)
		.first<{ organizationId: string }>();
	return row?.organizationId ?? null;
}

// A new user gets a personal company and becomes its admin (role "admin").
export async function createPersonalCompany(db: D1Database, user: { id: string; name?: string | null; email: string }) {
	const orgId = crypto.randomUUID();
	const now = new Date().toISOString();
	const label = (user.name || user.email.split("@")[0] || "My").slice(0, 60);
	await db.batch([
		db
			.prepare("INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)")
			.bind(orgId, `${label}'s company`, `c-${orgId.slice(0, 12)}`, now),
		db
			.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, 'admin', ?)")
			.bind(crypto.randomUUID(), orgId, user.id, now),
	]);
}

export function createAuth(e: AuthEnv) {
	const resource = `${e.BASE_URL}/mcp`;
	return betterAuth({
		baseURL: e.BASE_URL,
		secret: e.BETTER_AUTH_SECRET,
		database: e.DB,
		emailAndPassword: { enabled: true, minPasswordLength: 10, autoSignIn: true },
		// Better Auth's own /token (session JWT) is not used; MCP clients use /oauth2/token.
		disabledPaths: ["/token"],
		databaseHooks: {
			user: { create: { after: async (user) => createPersonalCompany(e.DB, user) } },
		},
		plugins: [
			organization({ creatorRole: "admin", allowUserToCreateOrganization: false }),
			jwt({ disableSettingJwtHeader: true }),
			mcp({
				loginPage: "/sign-in",
				consentPage: "/consent",
				resource,
				// The company id is put INSIDE the signed token when it is issued.
				customAccessTokenClaims: async ({ user }) => {
					const org = user ? await firstOrgOf(e.DB, user.id) : null;
					return org ? { org_id: org } : {};
				},
			}),
			cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
		],
	});
}
