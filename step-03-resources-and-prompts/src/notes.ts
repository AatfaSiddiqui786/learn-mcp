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

// Notes live in Workers KV (a store every copy of the Worker can reach),
// never in the Worker's memory, which can vanish between requests.
const key = (id: string) => `note:${id}`;

export async function listNotes(tag?: string): Promise<Note[]> {
	const { keys } = await env.NOTES.list({ prefix: "note:" });
	const notes = await Promise.all(keys.map((k) => env.NOTES.get<Note>(k.name, "json")));
	const all = notes.filter((n): n is Note => n !== null);
	return tag ? all.filter((n) => n.tags.includes(tag)) : all;
}

export async function getNote(id: string): Promise<Note | null> {
	return env.NOTES.get<Note>(key(id), "json");
}

export async function createNote(input: { title: string; body: string; tags: string[] }): Promise<Note> {
	const note: Note = {
		id: crypto.randomUUID(),
		title: input.title,
		body: input.body,
		tags: input.tags,
		createdAt: new Date().toISOString(),
	};
	await env.NOTES.put(key(note.id), JSON.stringify(note));
	return note;
}

export async function deleteNote(id: string): Promise<boolean> {
	const existing = await getNote(id);
	if (!existing) return false;
	await env.NOTES.delete(key(id));
	return true;
}
