https://learn-mcp-step-07.aatfasiddiqui.workers.dev/mcp
(live once the Worker is created in the Cloudflare dashboard and connected to this repo)

# Step 7: Multi-tenancy made the architecture, not an afterthought

## What was already true from steps 4-6
- Every row already carries org_id, with FORCE ROW LEVEL SECURITY (migration 0006).
- The company for a request was already resolved only from the verified token, and the role
  was already re-read from the membership table on every single call (src/principal.ts,
  resolvePrincipal) — so a demoted admin already lost admin rights on their very next call.

## What step 7 adds
- `src/tenant.ts`: tenantKey(), tenantObjectName() and a TenantEnvelope type, so every later
  step (KV settings, Durable Objects, queues, Workflows, tasks, events) scopes its names and
  messages to one company the same way, instead of each step inventing its own convention.
- `test/tenancy.test.ts`: cross-tenant tests, including the one gap steps 4-6 hadn't tested
  explicitly — a member **removed outright** (not just demoted) is refused on the very next
  request, and restoring their row afterwards doesn't silently re-grant access to a stale token.
- `TENANCY.md`: the decision record comparing shared-schema-with-RLS, schema-per-tenant and
  database-per-tenant, and why this server uses RLS for ordinary companies and would add a
  dedicated Neon database only for a genuine "enterprise" customer.

## Deliberately not built yet
A dedicated-database tier, per-company KV settings, invite/remove-member tools and per-company
SSO are all real step-7 scope, but building the dedicated-tier router needs a second Neon
database and Hyperdrive config that only makes sense once there's an actual customer who needs
it — building it speculatively now would be unused code with no real tenant to test it against.
TENANCY.md records this as a conscious choice, not a missed step.

## Practice answers
(to be written in my own words)

## Reflection
1.
2.
3.
