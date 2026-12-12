# Step 02 notes

**Live MCP URL:** https://learn-mcp-step-02.aatfasiddiqui.workers.dev/mcp

## What I built
A notes MCP server on Workers KV with `list_notes`, `get_note`, `create_note`, `delete_note`. Every tool has an outputSchema and structuredContent.

## Choices I made
- Tool descriptions say when to use each tool; errors are recoverable and name the next tool to call.
- Read tools are readOnly, `delete_note` is marked destructive.
- BAD_VS_GOOD.md compares a vague tool with a well-designed one.

## How to run
`npm install`, `npm run typecheck`, `npm test`, `npx cf dev` (local), `npx cf deploy` (deploy).

## Practice answers
Practice: (my 15 answers go here)

## Reflection
- What I learned: 
- What was hard and how I got past it: 
- What I will learn next on my own: 
