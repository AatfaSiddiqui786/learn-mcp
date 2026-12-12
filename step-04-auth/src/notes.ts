import { env } from "cloudflare:workers";
import { z } from "zod";

// One note. The shape is defined ONCE with Zod and reused for tool outputs.
export const NoteSchema = z.object({
	id: z.string(),
	title: z.string(),
	body: z.string(),
	tags: z.array(z.string()),
	createdAt: z.string(),
});
export type Note = z.infer<typeof NoteSchema>;

// WHO is asking. This is built from the VERIFIED token + the membership table,
// never from anything the AI or the user typed into a tool argument.
export type Principal = { userId: string; orgId: string; role: "admin" | "member" };

// Note ids come from tool arguments, so they may not contain ":" (the key separator).
// Otherwise a crafted id could climb out of the caller's own key prefix.
export const NoteId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid note id");

// Every key starts with the company AND the user: org:<orgId>:user:<userId>:note:<noteId>
const prefix = (p: Principal) => `org:${p.orgId}:user:${p.userId}:note:`;

export async function listNotes(p: Principal, tag?: string): Promise<Note[]> {
	const { keys } = await env.NOTES.list({ prefix: prefix(p) });
	const notes = await Promise.all(keys.map((k) => env.NOTES.get<Note>(k.name, "json")));
	const all = notes.filter((n): n is Note => n !== null);
	return tag ? all.filter((n) => n.tags.includes(tag)) : all;
}

export async function getNote(p: Principal, id: string): Promise<Note | null> {
	return env.NOTES.get<Note>(prefix(p) + NoteId.parse(id), "json");
}

export async function createNote(p: Principal, input: { title: string; body: string; tags: string[] }): Promise<Note> {
	const note: Note = {
		id: crypto.randomUUID(),
		title: input.title,
		body: input.body,
		tags: input.tags,
		createdAt: new Date().toISOString(),
	};
	await env.NOTES.put(prefix(p) + note.id, JSON.stringify(note));
	return note;
}

export async function deleteNote(p: Principal, id: string): Promise<boolean> {
	const existing = await getNote(p, id);
	if (!existing) return false;
	await env.NOTES.delete(prefix(p) + NoteId.parse(id));
	return true;
}
