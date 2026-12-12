-- 0003: SECOND normal form (2NF).
-- Rule: already 1NF, and every non-key column depends on the WHOLE key, not just part of it.
-- The key of staging.sales_1nf is (order_no, line_no). But:
--   customer_name, customer_email, customer_city, order_date depend on order_no ALONE (partial dependency)
--   category depends on product_name ALONE (partial dependency)
-- So we pull them out into their own tables, leaving only what belongs to the order LINE.
CREATE TABLE staging.sales_2nf_orders (
	order_no       text PRIMARY KEY,
	order_date     date NOT NULL,
	customer_name  text NOT NULL,
	customer_email text NOT NULL,
	customer_city  text NOT NULL
);
INSERT INTO staging.sales_2nf_orders
SELECT DISTINCT order_no, order_date, customer_name, customer_email, customer_city FROM staging.sales_1nf;

CREATE TABLE staging.sales_2nf_products (
	product_name  text PRIMARY KEY,
	category      text NOT NULL,
	current_price numeric(10,2) NOT NULL
);
INSERT INTO staging.sales_2nf_products
SELECT DISTINCT ON (product_name) product_name, category, unit_price
FROM staging.sales_1nf
ORDER BY product_name, order_date DESC, order_no DESC;   -- the newest price we ever saw is the current price

CREATE TABLE staging.sales_2nf_lines (
	order_no     text    NOT NULL REFERENCES staging.sales_2nf_orders (order_no),
	line_no      integer NOT NULL,
	product_name text    NOT NULL REFERENCES staging.sales_2nf_products (product_name),
	unit_price   numeric(10,2) NOT NULL,
	quantity     integer NOT NULL,
	PRIMARY KEY (order_no, line_no)
);
INSERT INTO staging.sales_2nf_lines
SELECT order_no, line_no, product_name, unit_price, quantity FROM staging.sales_1nf;
