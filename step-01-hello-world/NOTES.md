# Step 01 notes

**Live MCP URL:** https://learn-mcp-step-01.aatfasiddiqui.workers.dev/mcp

## What I built
Minimal remote MCP server on Cloudflare Workers (TypeScript) with two read-only tools: `greet` and `get_time` (bad timezone gives a recoverable error).

## Choices I made
- Stateless `createMcpHandler` on /mcp; a new `McpServer` is built per request so no request data lives in module scope.
- A test sends 20 concurrent `greet` calls and checks each reply has its own name.

## How to run
`npm install`, `npm run typecheck`, `npm test`, `npx cf dev` (local), `npx cf deploy` (deploy).

## Practice answers
Practice: (my 15 answers go here)

## Reflection
- What I learned: 
- What was hard and how I got past it: 
- What I will learn next on my own: 
