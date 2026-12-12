# Tenancy decision record — step 7

## The three isolation models

| Model | Isolation | Cost | Migrations | Noisy neighbours | Compliance |
|---|---|---|---|---|---|
| Shared schema + RLS (pool) | Good — enforced by Postgres policies on every row | Lowest — one database for everyone | One migration run, applies to all | Possible — all tenants share the same connections and I/O | Usually enough; not for a client that must have a separate database |
| Schema per tenant (bridge) | Better — separate namespaces, still one database | Medium — more objects to manage, same hardware | Must run once per schema (or a loop), slower as tenants grow | Still shares the underlying database's resources | Better, still one physical database |
| Database per tenant (silo) | Best — physically separate data and connections | Highest — one Neon project/branch per tenant, more Hyperdrive configs | Fully independent; easiest to restore one tenant alone | None between tenants | Easiest to point to for an auditor ("your data lives in its own database") |

## Decision

**Shared schema with forced row-level security (already built in step 6) for every ordinary
company**, and **a dedicated Neon database for an "enterprise" tier** — a company that pays for
or contractually requires its own database.

Reasoning:
- Almost every Stockroom distributor is small-to-medium: RLS already proved itself in step 6
  (FORCE ROW LEVEL SECURITY + `app.org_id` set per transaction), costs nothing extra per tenant,
  and one migration keeps every tenant current.
- The one large retailer that insists on its own database gets a second Hyperdrive config
  pointed at its own Neon database, with the exact same migrations applied — same code, same
  tools, different connection, chosen by the tenant's `tier` column.
- A schema-per-tenant middle ground was considered and rejected: it adds real operational work
  (one migration run per schema) without the strong guarantee a genuinely separate database
  gives the one customer who is actually asking for it.

## What carries the tenant, end to end

The company is resolved once per request, from the verified token only (`src/principal.ts`,
`resolvePrincipal`), which re-reads the membership table and role **on every call** — so a
removed member or a demoted admin loses access on their very next request, not whenever their
token happens to expire. Nothing downstream is allowed to accept an `org_id` or `user_id` as a
tool argument.

From that one `Principal`, `src/tenant.ts` gives every later step the same scoping rule:
- `tenantKey(principal, ...parts)` — for Workers KV keys (`org:<orgId>:settings`)
- `tenantObjectName(principal, ...parts)` — for Durable Object names
- `TenantEnvelope` — `{ orgId, userId, requestId }`, the shape every queue message, Workflow run,
  task and event will carry in later steps, so the handler that eventually processes it can
  re-check membership instead of trusting the payload.

## Still to do (needs the account owner, and a dedicated enterprise tier isn't justified until a
real enterprise customer exists)

- Create the `learn-mcp-step-07` Worker in Cloudflare and connect it to this repo.
- A `tier` column on the organization (shared vs dedicated) and a tenant router that picks the
  Hyperdrive config by tier — not built yet, because it needs a second Neon database and a
  second Hyperdrive config, which only makes sense once there is an actual dedicated-tier
  customer to build it for.
- Company tools (`list_my_companies`, `get_company_settings`, `update_company_settings`,
  `invite_member`, `remove_member`) and per-company SSO: not yet built.
