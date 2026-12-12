-- 0006: production hardening (book lesson 19, "Forced row-level security").
-- Every business table gets RLS, FORCED even for the table owner, so a bug in a query
-- can never return another company's rows: the database enforces it, not the application.
--
-- The company for the current statement comes from one session setting, app.org_id, which the
-- server sets with set_config(..., true) at the start of every transaction (see forTenant() in
-- src/db.ts). The setting is local to the transaction (the "true" third argument), so it can
-- never leak into another request's connection.
--
-- current_setting('app.org_id', true) returns NULL, never an error, when the setting was never
-- made. Every policy below is written so a missing setting means "match nothing" (fail closed),
-- not "match everything".

ALTER TABLE categories   ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories   FORCE ROW LEVEL SECURITY;
ALTER TABLE customers    ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers    FORCE ROW LEVEL SECURITY;
ALTER TABLE products     ENABLE ROW LEVEL SECURITY;
ALTER TABLE products     FORCE ROW LEVEL SECURITY;
ALTER TABLE orders       ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders       FORCE ROW LEVEL SECURITY;
ALTER TABLE order_items  ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items  FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON categories
	USING (org_id = current_setting('app.org_id', true))
	WITH CHECK (org_id = current_setting('app.org_id', true));

CREATE POLICY tenant_isolation ON customers
	USING (org_id = current_setting('app.org_id', true))
	WITH CHECK (org_id = current_setting('app.org_id', true));

CREATE POLICY tenant_isolation ON products
	USING (org_id = current_setting('app.org_id', true))
	WITH CHECK (org_id = current_setting('app.org_id', true));

CREATE POLICY tenant_isolation ON orders
	USING (org_id = current_setting('app.org_id', true))
	WITH CHECK (org_id = current_setting('app.org_id', true));

CREATE POLICY tenant_isolation ON order_items
	USING (org_id = current_setting('app.org_id', true))
	WITH CHECK (org_id = current_setting('app.org_id', true));

-- A sequence per company, for order numbers, so create_order never guesses an order_id.
CREATE TABLE IF NOT EXISTS order_counters (
	org_id   text    NOT NULL PRIMARY KEY,
	next_id  integer NOT NULL DEFAULT 1
);
ALTER TABLE order_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_counters
	USING (org_id = current_setting('app.org_id', true))
	WITH CHECK (org_id = current_setting('app.org_id', true));

CREATE OR REPLACE FUNCTION next_order_id(p_org_id text) RETURNS integer AS $$
	INSERT INTO order_counters (org_id, next_id) VALUES (p_org_id, 2)
	ON CONFLICT (org_id) DO UPDATE SET next_id = order_counters.next_id + 1
	RETURNING next_id - 1;
$$ LANGUAGE sql;
