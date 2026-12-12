-- 0002: FIRST normal form (1NF).
-- Rule: every cell holds ONE value, and every row can be told apart by a key.
-- What breaks it in staging.flat_sales: the product_name cell "A + B" holds two products,
-- and one price for both. We split such a row into one row per product, with each product's own price.
CREATE TABLE staging.sales_1nf (
	order_no       text    NOT NULL,
	line_no        integer NOT NULL,
	order_date     date    NOT NULL,
	customer_name  text    NOT NULL,
	customer_email text    NOT NULL,
	customer_city  text    NOT NULL,
	product_name   text    NOT NULL,
	category       text    NOT NULL,
	unit_price     numeric(10,2) NOT NULL,
	quantity       integer NOT NULL,
	PRIMARY KEY (order_no, line_no)
);

WITH single AS (
	SELECT product_name, min(category) AS category, min(unit_price) AS list_price
	FROM staging.flat_sales
	WHERE product_name NOT LIKE '% + %'
	GROUP BY product_name
), atoms AS (
	SELECT f.row_id, f.order_no, f.order_date, f.customer_name, f.customer_email, f.customer_city,
		btrim(part.name) AS product_name, part.ord AS part_no, f.unit_price AS cell_price, f.quantity,
		(f.product_name LIKE '% + %') AS was_bundle
	FROM staging.flat_sales f
	CROSS JOIN LATERAL unnest(string_to_array(f.product_name, ' + ')) WITH ORDINALITY AS part(name, ord)
)
INSERT INTO staging.sales_1nf
SELECT a.order_no,
	row_number() OVER (PARTITION BY a.order_no ORDER BY a.row_id, a.part_no),
	a.order_date, a.customer_name, a.customer_email, a.customer_city,
	a.product_name,
	COALESCE(s.category, (SELECT category FROM staging.flat_sales WHERE product_name = a.product_name LIMIT 1)),
	CASE WHEN a.was_bundle THEN s.list_price ELSE a.cell_price END,
	a.quantity
FROM atoms a LEFT JOIN single s ON s.product_name = a.product_name;
