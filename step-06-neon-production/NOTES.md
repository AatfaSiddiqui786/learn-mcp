https://learn-mcp-step-06.aatfasiddiqui.workers.dev/mcp
(live once the Worker is created in the Cloudflare dashboard and connected to this repo — see "Step 6: still to do" below)

# Step 6: Neon in production (Hyperdrive + forced row-level security)

## What's new since step 5
- **Hyperdrive**: `cloudflare.config.ts` declares a `HYPERDRIVE` binding. It needs a Hyperdrive
  config created in the Cloudflare dashboard (paste the Neon connection string there), with
  query caching turned OFF since every request must see the other tenant's latest rows too.
- **Forced row-level security** (db/migrations/0006_row_level_security.sql): every business table
  (categories, customers, products, orders, order_items) has `FORCE ROW LEVEL SECURITY`, so even a
  bug in a query can never return another company's rows — the database enforces it, not the
  application. The company for the current statement comes from one session setting,
  `app.org_id`, set with `set_config(..., true)` at the start of every transaction
  (see `forTenant()` in src/db.ts) so it can never leak into another request's connection.
- **Three new tools** (src/business.ts, registered in src/index.ts):
  - `list_orders`: paginated (cursor-based), optional customer filter.
  - `get_sales_summary`: totals grouped by month, product or customer.
  - `create_order`: validated and transactional — one order plus its line items, or nothing.
- **order_counters** table + `next_order_id()` function: every company gets its own order-number
  sequence, so `create_order` never has to guess an id.

## Step 6: still to do (needs the account owner)
1. Create a Hyperdrive config in the Cloudflare dashboard (Workers & Pages → Hyperdrive), pasting
   the Neon connection string, and give me the config id to put in `cloudflare.config.ts`.
2. Create the Worker `learn-mcp-step-06` in the Cloudflare dashboard and connect it to this
   GitHub repo (same way `learn-mcp-step-05` was connected), so pushes build and deploy it.
3. Once deployed: run the real-database tests (`npm run test:db`, needs `TEST_DATABASE_URL`) to
   check the tenant-isolation "data matrix" (a query missing its WHERE, a policy without
   WITH CHECK, a query that bypasses the tenant helper — all three must still fail closed).

---

# Step 5: Relational databases and normal forms with Neon

## What I built
The step 4 server (sign-in with Better Auth, company separation, admin-only member list) now has a real business database: Neon Postgres. Auth data stays in D1. The KV notes tools are gone; three read-only sales tools replace them:

- describe_schema: the tables, columns, primary keys, foreign keys and checks.
- answer_business_question: one of ten named questions (monthly_revenue, top_products, best_customers and so on). Each one is a fixed query with parameters. The model never sends SQL.
- compare_designs: runs the same question on the flat spreadsheet and on the normalized tables and lists the anomalies the flat design causes.

list_company_members from step 4 is still there (admins only).

## How the data flows
1. Migrations (db/migrations/0001 to 0005) run in order, once each, recorded in schema_migrations. The runner is in src/migrate-runner.ts. It runs when the Worker starts, and also with npm run migrate. I wrote my own small runner because it is a few lines, it works the same in the Worker and on my laptop, and step 6 changes how the connection is made.
2. The first time a signed-in company uses the server, seed_company(org_id) copies the sample sales into that company. It does nothing if the company already has data.
3. Every tool query takes the company id from the verified token and matches org_id in every join.

## The messy spreadsheet (migration 0001)
staging.flat_sales has 1,400 rows: one per order line, repeating the customer's name, email and city and the product's name, category and price on every row. 14 rows have two products in one cell ("A + B"). Some customers are spelled two ways ("Lahore" and "lahore"), and some moved city during the year.

Anomalies you can see with queries:
- Update anomaly: to change one customer's city you must change every one of their rows. Miss one and the customer lives in two cities.
- Insert anomaly: you cannot record a new product or a new customer until they have an order, because the row IS an order line.
- Delete anomaly: deleting a customer's only order line also deletes everything we know about that customer and that product.

## 1NF (migration 0002): one value per cell
Rule: every cell holds one value and every row has a key. Broken by: product_name in the 14 bundle rows. Fix: staging.sales_1nf, one row per product, key (order_no, line_no), 1,414 rows.

## 2NF (migration 0003): the whole key
Rule: no column may depend on only part of a composite key. The key is (order_no, line_no). Broken by: order date and the customer's name, email and city (they depend on order_no only), and category (it depends on product_name only). Fix: sales_2nf_orders, sales_2nf_products and sales_2nf_lines.

## 3NF (migration 0004): nothing depends on a non-key column
Rule: no non-key column may depend on another non-key column. Broken by: order_no leads to customer_email, which leads to name and city, and product leads to category. Fix: separate customers and categories tables. Every table now has org_id in its primary key and in every foreign key, so a row can never point at another company's row. There are NOT NULL, CHECK and UNIQUE constraints (positive quantity, a valid email shape, one email per company, one product name per company).

I kept unit_price on order_items on purpose. It is a copy of the product's price at the time of the sale. If it were only in products, raising a price would rewrite the history of every old order. The price_changes question shows this: 4 products had two different prices during the year.

## Entity relationship diagram
```mermaid
erDiagram
    categories ||--o{ products : has
    customers ||--o{ orders : places
    orders ||--|{ order_items : contains
    products ||--o{ order_items : "sold as"
    categories { text org_id PK; int category_id PK; text name }
    customers { text org_id PK; int customer_id PK; text name; text email; text city }
    products { text org_id PK; int product_id PK; int category_id FK; text name; numeric current_price }
    orders { text org_id PK; int order_id PK; int customer_id FK; date order_date }
    order_items { text org_id PK; int order_id PK; int line_no PK; int product_id FK; int quantity; numeric unit_price }
```

## Choices I made
- node-postgres (pg) with one short connection per tool call, and an error listener on every client so a dropped connection is logged instead of crashing the request.
- Tests use a real Postgres that the test run creates and drops (npm run test:db), not a mock, so a wrong SQL statement fails the test. The Worker tests (npm test) cover sign-in, members and the tool list.
- A cross-company check runs inside the tests: another company's rows never appear in any of the ten answers.
- The flat spreadsheet is a shared sample with no company data, so compare_designs may show it to every company.

## How to run
1. npm install
2. Copy .dev.vars.example to .dev.vars and fill in BETTER_AUTH_SECRET and DATABASE_URL.
3. npm run migrate (applies the Neon migrations), npm test (Worker tests), npm run test:db (needs TEST_DATABASE_URL, a Postgres where the user may create databases).
4. Deploy: both BETTER_AUTH_SECRET and DATABASE_URL are runtime secrets set in the Cloudflare dashboard. Nothing secret is in git.

## Practice answers
(to be written in my own words)

## Reflection
1. 
2. 
3. 
