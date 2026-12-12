export type Principal = { userId: string; orgId: string; role: "admin" | "member" };

export class Forbidden extends Error {}

// Turn VERIFIED token claims into a Principal. Two rules:
//  1. company id and user id come from the signed token, never from tool arguments;
//  2. the ROLE is read from the membership table on EVERY request, so removing someone
//     or demoting an admin takes effect immediately (a token never carries the role).
export async function resolvePrincipal(db: D1Database, claims: Record<string, unknown>): Promise<Principal> {
	const userId = typeof claims.sub === "string" ? claims.sub : "";
	const orgId = typeof claims.org_id === "string" ? claims.org_id : "";
	if (!userId || !orgId) throw new Forbidden("403 Forbidden: this token is not linked to a company. Reconnect the server.");
	const row = await db
		.prepare("SELECT role FROM member WHERE userId = ? AND organizationId = ?")
		.bind(userId, orgId)
		.first<{ role: string }>();
	if (!row) throw new Forbidden("403 Forbidden: you are not a member of this company any more.");
	return { userId, orgId, role: row.role === "admin" ? "admin" : "member" };
}

export async function listMembers(db: D1Database, p: Principal) {
	if (p.role !== "admin") throw new Forbidden("403 Forbidden: only company admins can list members.");
	const { results } = await db
		.prepare(
			'SELECT u.id AS id, u.name AS name, u.email AS email, m.role AS role FROM member m JOIN "user" u ON u.id = m.userId WHERE m.organizationId = ? ORDER BY m.createdAt ASC',
		)
		.bind(p.orgId)
		.all<{ id: string; name: string; email: string; role: string }>();
	return results;
}
