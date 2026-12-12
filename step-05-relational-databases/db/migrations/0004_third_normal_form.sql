-- 0004: THIRD normal form (3NF), and every table now belongs to a company (tenant).
-- Rule: already 2NF, and no non-key column depends on another non-key column (no transitive dependency).
-- Still wrong in staging.sales_2nf_orders:  order_no -> customer_email -> customer_name, customer_city
--   (the customer's name and city repeat on every one of their orders, and can drift apart)
-- Still wrong in staging.sales_2nf_products: product -> category   (category is its own thing)
-- Fix: customers and categories become their own tables.
--
-- Multi-tenancy (book lesson 19.7): org_id is part of EVERY primary key and EVERY foreign key,
-- so a row can never point at another company's row. org_id is the company id from step 4.
--
-- unit_price on order_items is a COPY of the product's price at the time of sale, kept on purpose:
-- a later price change must not rewrite the history of old orders.
CREATE TABLE categories (
	org_id      text    NOT NULL,
	category_id integer NOT NULL,
	name        text    NOT NULL CHECK (btrim(name) <> ''),
	PRIMARY KEY (org_id, category_id),
	UNIQUE (org_id, name)
);

CREATE TABLE customers (
	org_id      text    NOT NULL,
	customer_id integer NOT NULL,
	name        text    NOT NULL CHECK (btrim(name) <> ''),
	email       text    NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+$'),
	city        text    NOT NULL CHECK (btrim(city) <> ''),
	PRIMARY KEY (org_id, customer_id),
	UNIQUE (org_id, email)
);

CREATE TABLE products (
	org_id        text    NOT NULL,
	product_id    integer NOT NULL,
	category_id   integer NOT NULL,
	name          text    NOT NULL CHECK (btrim(name) <> ''),
	current_price numeric(10,2) NOT NULL CHECK (current_price >= 0),
	PRIMARY KEY (org_id, product_id),
	UNIQUE (org_id, name),
	FOREIGN KEY (org_id, category_id) REFERENCES categories (org_id, category_id)
);

CREATE TABLE orders (
	org_id      text    NOT NULL,
	order_id    integer NOT NULL,
	customer_id integer NOT NULL,
	order_date  date    NOT NULL,
	PRIMARY KEY (org_id, order_id),
	FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, customer_id)
);

CREATE TABLE order_items (
	org_id     text    NOT NULL,
	order_id   integer NOT NULL,
	line_no    integer NOT NULL CHECK (line_no > 0),
	product_id integer NOT NULL,
	quantity   integer NOT NULL CHECK (quantity > 0),
	unit_price numeric(10,2) NOT NULL CHECK (unit_price >= 0),
	PRIMARY KEY (org_id, order_id, line_no),
	FOREIGN KEY (org_id, order_id)   REFERENCES orders   (org_id, order_id),
	FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, product_id)
);

CREATE INDEX orders_by_date      ON orders (org_id, order_date);
CREATE INDEX order_items_product ON order_items (org_id, product_id);
CREATE INDEX orders_by_customer  ON orders (org_id, customer_id);
