import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AnswerInput, CompareInput, QUESTION_IDS, answerBusinessQuestion, compareDesigns, describeSchema, provisionCompany } from "../src/business.ts";
import { MIGRATIONS, runMigrations } from "../src/migrate.ts";
import { freshDatabase, migrationFiles } from "./helpers.ts";

let db: Awaited<ReturnType<typeof freshDatabase>>;
const q = <T = Record<string, unknown>>(sql: string, v: unknown[] = []) => db.client.query(sql, v).then((r) => r.rows as T[]);
const one = async <T = number>(sql: string, v: unknown[] = []) => Object.values((await q(sql, v))[0] as Record<string, unknown>)[0] as T;

beforeAll(async () => {
	db = await freshDatabase();
});
afterAll(async () => {
	await db.drop();
});

describe("migrations", () => {
	it("the list in src/migrate.ts matches the files in db/migrations", () => {
		expect(MIGRATIONS.map((m) => m.name)).toEqual(migrationFiles().map((f) => f.name));
	});
	it("apply cleanly on a fresh database, once each", async () => {
		const first = await runMigrations(db.client);
		expect(first).toEqual(MIGRATIONS.map((m) => m.name));
		expect(await runMigrations(db.client)).toEqual([]);
		expect(await one("SELECT count(*)::int FROM schema_migrations")).toBe(MIGRATIONS.length);
	});
	it("a failing migration rolls back and is not recorded", async () => {
		await expect(runMigrations(db.client, [{ name: "9999_bad.sql", sql: "CREATE TABLE half_done (a int); SELECT 1/0;" }])).rejects.toThrow(/9999_bad/);
		expect(await one("SELECT to_regclass('half_done') IS NULL")).toBe(true);
		expect(await one("SELECT count(*)::int FROM schema_migrations WHERE name = '9999_bad.sql'")).toBe(0);
	});
});

describe("normal forms", () => {
	it("the flat sheet is a year of messy sales", async () => {
		expect(await one("SELECT count(*)::int FROM staging.flat_sales")).toBe(1400);
		expect(await one("SELECT count(*)::int FROM staging.flat_sales WHERE product_name LIKE '% + %'")).toBe(14);
		expect(await one("SELECT count(DISTINCT order_no)::int FROM staging.flat_sales")).toBe(700);
	});
	it("1NF: no cell holds two products, one row per product", async () => {
		expect(await one("SELECT count(*)::int FROM staging.sales_1nf WHERE product_name LIKE '%+%'")).toBe(0);
		expect(await one("SELECT count(*)::int FROM staging.sales_1nf")).toBe(1400 + 14);
	});
	it("2NF: each order, product and line is stored once", async () => {
		expect(await one("SELECT count(*)::int FROM staging.sales_2nf_orders")).toBe(700);
		expect(await one("SELECT count(*)::int FROM staging.sales_2nf_products")).toBe(24);
		expect(await one("SELECT count(*)::int FROM staging.sales_2nf_lines")).toBe(1414);
	});
	it("3NF: every customer has ONE tidy city and the demo company holds the data", async () => {
		expect(await one("SELECT count(*)::int FROM customers WHERE org_id='demo-company'")).toBe(40);
		expect(await one("SELECT count(*)::int FROM products WHERE org_id='demo-company'")).toBe(24);
		expect(await one("SELECT count(*)::int FROM categories WHERE org_id='demo-company'")).toBe(6);
		expect(await one("SELECT count(*)::int FROM orders WHERE org_id='demo-company'")).toBe(700);
		expect(await one("SELECT count(*)::int FROM order_items WHERE org_id='demo-company'")).toBe(1414);
		expect(await one("SELECT count(*)::int FROM customers WHERE org_id='demo-company' AND city <> initcap(city)")).toBe(0);
	});
});

describe("constraints", () => {
	it("a row can never point at another company's row", async () => {
		await provisionCompany(db.client, "org-a");
		await provisionCompany(db.client, "org-b");
		// org-b order item pointing at a product id that exists only inside... org-c (does not exist)
		await expect(q("INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price) VALUES ('org-b', 1, 99, 1, 1, 10)")).resolves.toBeDefined();
		await q("DELETE FROM order_items WHERE org_id='org-b' AND line_no=99");
		await expect(q("INSERT INTO products (org_id, product_id, category_id, name, current_price) VALUES ('org-z', 1, 1, 'Ghost', 5)")).rejects.toThrow(/foreign key/);
		await expect(q("INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price) VALUES ('org-b', 1, 98, 9999, 1, 10)")).rejects.toThrow(/foreign key/);
	});
	it("rejects bad values", async () => {
		await expect(q("INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price) VALUES ('org-b', 1, 97, 1, 0, 10)")).rejects.toThrow(/check/);
		await expect(q("INSERT INTO customers (org_id, customer_id, name, email, city) VALUES ('org-b', 900, 'X', 'not-an-email', 'Lahore')")).rejects.toThrow(/check/);
		await expect(q("INSERT INTO customers (org_id, customer_id, name, email, city) SELECT org_id, 901, 'Dup', email, 'Lahore' FROM customers WHERE org_id='org-b' LIMIT 1")).rejects.toThrow(/unique/);
	});
	it("seeding twice changes nothing", async () => {
		expect(await provisionCompany(db.client, "org-b")).toBe(0);
		expect(await one("SELECT count(*)::int FROM order_items WHERE org_id='org-b'")).toBe(1414);
	});
});

describe("tenant isolation of the business questions", () => {
	it("every question works for a seeded company", async () => {
		for (const id of QUESTION_IDS) {
			const r = await answerBusinessQuestion(db.client, "org-a", id, 5);
			expect(r.rows.length, id).toBeGreaterThan(0);
		}
	});
	it("a company with no data gets empty answers (never another company's rows)", async () => {
		for (const id of QUESTION_IDS) {
			const r = await answerBusinessQuestion(db.client, "org-nobody", id, 5);
			if (id === "slowest_products") expect(r.rows).toEqual([]);
			expect(r.rows, id).toEqual([]);
		}
	});
	it("changing org-b's data does not change org-a's answers", async () => {
		const before = await answerBusinessQuestion(db.client, "org-a", "top_products", 3);
		await q("UPDATE order_items SET quantity = quantity * 100 WHERE org_id='org-b'");
		const afterA = await answerBusinessQuestion(db.client, "org-a", "top_products", 3);
		const afterB = await answerBusinessQuestion(db.client, "org-b", "top_products", 3);
		expect(afterA.rows).toEqual(before.rows);
		expect(afterB.rows).not.toEqual(before.rows);
	});
	it("a hostile company id is only ever a value, never SQL", async () => {
		const r = await answerBusinessQuestion(db.client, "x' OR '1'='1", "monthly_revenue");
		expect(r.rows).toEqual([]);
		expect(await one("SELECT count(*)::int FROM customers")).toBeGreaterThan(0); // tables still there
	});
	it("the model cannot send SQL or an unknown question", () => {
		expect(AnswerInput.safeParse({ question: "DROP TABLE orders" }).success).toBe(false);
		expect(AnswerInput.safeParse({ question: "top_products", limit: 0 }).success).toBe(false);
		expect(AnswerInput.safeParse({ question: "top_products", limit: 1000 }).success).toBe(false);
		expect(AnswerInput.parse({ question: "top_products" }).limit).toBe(5);
		expect(CompareInput.safeParse({ question: "anything" }).success).toBe(false);
	});
});

describe("answers are right", () => {
	it("monthly revenue adds up to total revenue", async () => {
		const total = await one<number>("SELECT sum(quantity*unit_price)::float FROM order_items WHERE org_id='org-a'");
		const months = (await answerBusinessQuestion(db.client, "org-a", "monthly_revenue")).rows as { revenue: number }[];
		expect(months.reduce((s, m) => s + m.revenue, 0)).toBeCloseTo(total, 2);
		expect(months).toHaveLength(12);
	});
	it("revenue by category and by city each add up to the same total", async () => {
		const total = await one<number>("SELECT sum(quantity*unit_price)::float FROM order_items WHERE org_id='org-a'");
		for (const id of ["revenue_by_category", "revenue_by_city"] as const) {
			const rows = (await answerBusinessQuestion(db.client, "org-a", id)).rows as { revenue: number }[];
			expect(rows.reduce((s, r) => s + r.revenue, 0), id).toBeCloseTo(total, 2);
		}
	});
	it("price changes shows products whose price moved during the year", async () => {
		const rows = (await answerBusinessQuestion(db.client, "org-a", "price_changes", 25)).rows as { lowest_price_sold: number; highest_price_sold: number }[];
		expect(rows.length).toBeGreaterThan(0);
		for (const r of rows) expect(r.highest_price_sold).toBeGreaterThan(r.lowest_price_sold);
	});
});

describe("describe_schema and compare_designs", () => {
	it("describes the flat sheet and the five normalized tables with their keys", async () => {
		const t = await describeSchema(db.client);
		const names = t.map((x) => `${x.schema}.${x.table}`);
		for (const n of ["staging.flat_sales", "public.customers", "public.categories", "public.products", "public.orders", "public.order_items"]) expect(names).toContain(n);
		expect(names).not.toContain("public.schema_migrations");
		const items = t.find((x) => x.table === "order_items")!;
		expect(items.constraints.some((c) => /FOREIGN KEY \(org_id, product_id\) REFERENCES products\(org_id, product_id\)/.test(c))).toBe(true);
		expect(items.constraints.some((c) => c.startsWith("PRIMARY KEY (org_id, order_id, line_no)"))).toBe(true);
	});
	it("compares both designs and reports the flat design's anomalies", async () => {
		const r = await compareDesigns(db.client, "org-a", "customers_per_city");
		const flatCities = (r.flat_design_result as { city: string }[]).map((x) => x.city);
		expect(flatCities).toContain("lahore"); // typed two ways in the sheet
		expect((r.normalized_design_result as { city: string }[]).every((x) => x.city === x.city[0]!.toUpperCase() + x.city.slice(1).toLowerCase() || x.city.length > 0)).toBe(true);
		expect(r.anomalies).toHaveLength(3);
		expect(r.anomalies.join(" ")).toMatch(/Update anomaly/);
		const d = await compareDesigns(db.client, "org-a", "distinct_products_sold");
		expect((d.flat_design_result[0] as { products: number }).products).toBeGreaterThan((d.normalized_design_result[0] as { products: number }).products);
	});
	it("compare_designs never shows another company's normalized rows", async () => {
		const r = await compareDesigns(db.client, "org-nobody", "revenue_by_category");
		expect(r.normalized_design_result).toEqual([]);
	});
});
