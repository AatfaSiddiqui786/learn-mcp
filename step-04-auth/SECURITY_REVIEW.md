# Step 4 security review

| Risk | What I did | Where it is tested |
|---|---|---|
| One user reading another user's notes | Key is org:<orgId>:user:<userId>:note:<id>, ids come from the token | test/isolation.test.ts |
| Another company reading notes | Same key prefix, org id must match a real membership | test/isolation.test.ts |
| Crafted note id escaping the prefix | Id regex allows only letters, digits, - and _ | test/isolation.test.ts |
| Member calling an admin tool | Role looked up from member table on every request, 403 for members | test/isolation.test.ts |
| Stale role after demotion | No role in the token, DB lookup each call | test/isolation.test.ts |
| Token for a company the user left | Membership checked each call | test/isolation.test.ts |
| No or fake token on /mcp | 401 with resource_metadata challenge | test/endpoint.test.ts |
| Server-side request forgery through client metadata URLs | https only, no IP or local hosts, no credentials, no custom port, redirect manual, 3xx refused, 5s timeout, 64 KB cap | test/oauth-network.test.ts |
| Secret in git | BETTER_AUTH_SECRET is a runtime secret, only .dev.vars.example is committed | review of the repo |
| Password guessing | Minimum 10 characters, Better Auth rate limiting | Better Auth defaults |

## Known limit
Cloudflare Workers cannot pin the DNS answer for a fetch. A public hostname that resolves to a private address could still pass the hostname check. The Workers network does not reach private ranges of other tenants, redirects are refused and the response is size and time limited, so the impact is small. With more time I would add a DNS-over-HTTPS check before the fetch.

## Not done yet
End to end sign-in tested from Claude and ChatGPT on the deployed server is recorded in the screenshots claude.png and chatgpt.png.
