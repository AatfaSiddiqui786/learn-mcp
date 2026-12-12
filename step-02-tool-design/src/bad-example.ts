// A DELIBERATELY BAD tool, kept only for the comparison in BAD_VS_GOOD.md.
// It is NOT registered on the server.
export const badTool = {
	name: "do_note", // vague name: what does it do?
	// no description: the model has nothing to read when choosing a tool
	inputSchema: {
		type: "object",
		properties: {
			a: {}, // no type, no meaning
			b: {}, // loose: accepts anything
		},
	},
	// no annotations: the host cannot tell this one deletes data
};
