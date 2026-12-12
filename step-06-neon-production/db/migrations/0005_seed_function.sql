-- 0005: copy the sample data into a company.
-- seed_company(org) is safe to call twice: it does nothing if the company already has customers.
-- It returns how many order lines it copied. The demo company is loaded here; a signed-in
-- user's own company is loaded the first time they ask a business question.
CREATE FUNCTION seed_company(target_org text) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
	IF target_org IS NULL OR btrim(target_org) = '' THEN RAISE EXCEPTION 'org id is required'; END IF;
	-- one loader per company at a time
	PERFORM pg_advisory_xact_lock(hashtextextended('seed_company:' || target_org, 0));
	IF EXISTS (SELECT 1 FROM customers WHERE org_id = target_org) THEN RETURN 0; END IF;

	INSERT INTO categories (org_id, category_id, name)
	SELECT target_org, dense_rank() OVER (ORDER BY category), category
	FROM (SELECT DISTINCT category FROM staging.sales_2nf_products) c;

	-- Customer: one row per email. Their name and city are the ones on their NEWEST order,
	-- written in one tidy form (this fixes "lahore" vs "Lahore" and a customer who moved).
	INSERT INTO customers (org_id, customer_id, name, email, city)
	SELECT target_org, dense_rank() OVER (ORDER BY lower(customer_email)), customer_name, lower(customer_email), initcap(customer_city)
	FROM (
		SELECT DISTINCT ON (lower(customer_email)) customer_name, customer_email, customer_city
		FROM staging.sales_2nf_orders ORDER BY lower(customer_email), order_date DESC, order_no DESC
	) latest;

	INSERT INTO products (org_id, product_id, category_id, name, current_price)
	SELECT target_org, dense_rank() OVER (ORDER BY p.product_name), c.category_id, p.product_name, p.current_price
	FROM staging.sales_2nf_products p
	JOIN categories c ON c.org_id = target_org AND c.name = p.category;

	INSERT INTO orders (org_id, order_id, customer_id, order_date)
	SELECT target_org, substr(o.order_no, 4)::integer, cu.customer_id, o.order_date
	FROM staging.sales_2nf_orders o
	JOIN customers cu ON cu.org_id = target_org AND cu.email = lower(o.customer_email);

	INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
	SELECT target_org, substr(l.order_no, 4)::integer, l.line_no, pr.product_id, l.quantity, l.unit_price
	FROM staging.sales_2nf_lines l
	JOIN products pr ON pr.org_id = target_org AND pr.name = l.product_name;
	GET DIAGNOSTICS n = ROW_COUNT;
	RETURN n;
END $$;

SELECT seed_company('demo-company');
