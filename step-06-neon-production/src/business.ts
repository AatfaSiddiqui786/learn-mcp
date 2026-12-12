import { z } from "zod";
import type { Queryable } from "./db.ts";

// Every query below is FIXED text with $-parameters. The model never sends SQL.
// Every query is scoped to ONE company: $1 is always the company id, taken from the
// verified token by the caller, and every table in a join is matched on org_id too.

export const QUESTION_IDS = [
	"monthly_revenue",
	"orders_per_month",
	"top_products",
	"slowest_products",
	"best_customers",
	"repeat_customers",
	"revenue_by_category",
	"revenue_by_city",
	"average_order_value",
	"price_changes",
] as const;
export type QuestionId = (typeof QUESTION_IDS)[number];

type Question = { title: string; sql: string; usesLimit: boolean };
const REV = "sum(i.quantity * i.unit_price)";

export const QUESTIONS: Record<QuestionId, Question> = {
	monthly_revenue: {
		title: "Revenue for each month",
		usesLimit: false,
		sql: `SELECT to_char(date_trunc('month', o.order_date), 'YYYY-MM') AS month, ${REV}::float AS revenue
			FROM order_items i JOIN orders o ON o.org_id = i.org_id AND o.order_id = i.order_id
			WHERE i.org_id = $1 GROUP BY 1 ORDER BY 1`,
	},
	orders_per_month: {
		title: "Number of orders each month",
		usesLimit: false,
		sql: `SELECT to_char(date_trunc('month', order_date), 'YYYY-MM') AS month, count(*)::int AS orders
			FROM orders WHERE org_id = $1 GROUP BY 1 ORDER BY 1`,
	},
	top_products: {
		title: "Best-selling products by revenue",
		usesLimit: true,
		sql: `SELECT p.name AS product, sum(i.quantity)::int AS units, ${REV}::float AS revenue
			FROM order_items i JOIN products p ON p.org_id = i.org_id AND p.product_id = i.product_id
			WHERE i.org_id = $1 GROUP BY p.name ORDER BY revenue DESC, product LIMIT $2`,
	},
	slowest_products: {
		title: "Slowest-selling products by units",
		usesLimit: true,
		sql: `SELECT p.name AS product, COALESCE(sum(i.quantity), 0)::int AS units
			FROM products p LEFT JOIN order_items i ON i.org_id = p.org_id AND i.product_id = p.product_id
			WHERE p.org_id = $1 GROUP BY p.name ORDER BY units, product LIMIT $2`,
	},
	best_customers: {
		title: "Customers who spent the most",
		usesLimit: true,
		sql: `SELECT c.name AS customer, c.city, count(DISTINCT o.order_id)::int AS orders, ${REV}::float AS spent
			FROM customers c
			JOIN orders o ON o.org_id = c.org_id AND o.customer_id = c.customer_id
			JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
			WHERE c.org_id = $1 GROUP BY c.customer_id, c.name, c.city ORDER BY spent DESC, customer LIMIT $2`,
	},
	repeat_customers: {
		title: "Customers who ordered more than once",
		usesLimit: true,
		sql: `SELECT c.name AS customer, c.city, count(*)::int AS orders, min(o.order_date)::text AS first_order, max(o.order_date)::text AS last_order
			FROM customers c JOIN orders o ON o.org_id = c.org_id AND o.customer_id = c.customer_id
			WHERE c.org_id = $1 GROUP BY c.customer_id, c.name, c.city HAVING count(*) > 1
			ORDER BY orders DESC, customer LIMIT $2`,
	},
	revenue_by_category: {
		title: "Revenue for each product category",
		usesLimit: false,
		sql: `SELECT cat.name AS category, ${REV}::float AS revenue
			FROM order_items i
			JOIN products p ON p.org_id = i.org_id AND p.product_id = i.product_id
			JOIN categories cat ON cat.org_id = p.org_id AND cat.category_id = p.category_id
			WHERE i.org_id = $1 GROUP BY cat.name ORDER BY revenue DESC`,
	},
	revenue_by_city: {
		title: "Revenue for each customer city",
		usesLimit: false,
		sql: `SELECT c.city, ${REV}::float AS revenue, count(DISTINCT c.customer_id)::int AS customers
			FROM order_items i
			JOIN orders o ON o.org_id = i.org_id AND o.order_id = i.order_id
			JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
			WHERE i.org_id = $1 GROUP BY c.city ORDER BY revenue DESC`,
	},
	average_order_value: {
		title: "Average order value, overall and per month",
		usesLimit: false,
		sql: `SELECT to_char(date_trunc('month', o.order_date), 'YYYY-MM') AS month,
				round((${REV} / count(DISTINCT o.order_id))::numeric, 2)::float AS average_order_value
			FROM order_items i JOIN orders o ON o.org_id = i.org_id AND o.order_id = i.order_id
			WHERE i.org_id = $1 GROUP BY 1 ORDER BY 1`,
	},
	price_changes: {
		title: "Products whose selling price changed over the year (why order_items keeps its own unit_price)",
		usesLimit: true,
		sql: `SELECT p.name AS product, min(i.unit_price)::float AS lowest_price_sold, max(i.unit_price)::float AS highest_price_sold,
				p.current_price::float AS current_price
			FROM order_items i JOIN products p ON p.org_id = i.org_id AND p.product_id = i.product_id
			WHERE i.org_id = $1 GROUP BY p.product_id, p.name, p.current_price
			HAVING min(i.unit_price) <> max(i.unit_price) ORDER BY p.name LIMIT $2`,
	},
};

export const AnswerInput = z.object({
	question: z.enum(QUESTION_IDS).describe("Which named business question to answer"),
	limit: z.number().int().min(1).max(25).default(5).describe("How many rows for ranking questions (default 5)"),
});

export async function answerBusinessQuestion(db: Queryable, orgId: string, question: QuestionId, limit = 5) {
	const q = QUESTIONS[question];
	if (!q) throw new Error(`unknown question: ${question}`);
	const params: unknown[] = q.usesLimit ? [orgId, limit] : [orgId];
	const { rows } = await db.query(q.sql, params);
	return { question, title: q.title, rows };
}

// ---- describe_schema ----------------------------------------------------------------------

export type TableInfo = {
	schema: string;
	table: string;
	columns: { name: string; type: string; nullable: boolean }[];
	constraints: string[];
};

export async function describeSchema(db: Queryable): Promise<TableInfo[]> {
	const cols = await db.query<{ table_schema: string; table_name: string; column_name: string; data_type: string; is_nullable: string }>(
		`SELECT table_schema, table_name, column_name, data_type, is_nullable
		 FROM information_schema.columns
		 WHERE table_schema IN ('public', 'staging') AND table_name <> 'schema_migrations'
		 ORDER BY table_schema, table_name, ordinal_position`,
	);
	const cons = await db.query<{ schema: string; table: string; def: string }>(
		`SELECT n.nspname AS schema, c.relname AS "table", pg_get_constraintdef(k.oid) AS def
		 FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
		 WHERE n.nspname IN ('public', 'staging') AND c.relname <> 'schema_migrations' AND k.contype IN ('p', 'f', 'u', 'c')
		 ORDER BY n.nspname, c.relname, k.contype DESC, k.conname`,
	);
	const tables = new Map<string, TableInfo>();
	for (const c of cols.rows) {
		const key = `${c.table_schema}.${c.table_name}`;
		if (!tables.has(key)) tables.set(key, { schema: c.table_schema, table: c.table_name, columns: [], constraints: [] });
		tables.get(key)!.columns.push({ name: c.column_name, type: c.data_type, nullable: c.is_nullable === "YES" });
	}
	for (const k of cons.rows) tables.get(`${k.schema}.${k.table}`)?.constraints.push(k.def);
	return [...tables.values()];
}

// ---- compare_designs ----------------------------------------------------------------------
// Runs the SAME question on the flat spreadsheet (staging.flat_sales) and on the normalized
// tables of the caller's company. The flat sheet is a shared SAMPLE: it holds no company's
// private data, so every company may look at it. The normalized side is scoped to the company.

export const COMPARE_IDS = ["customers_per_city", "revenue_by_category", "distinct_products_sold"] as const;
export type CompareId = (typeof COMPARE_IDS)[number];
export const CompareInput = z.object({
	question: z.enum(COMPARE_IDS).describe("Which question to run on both designs"),
});

const COMPARISONS: Record<CompareId, { title: string; flat: string; normalized: string }> = {
	customers_per_city: {
		title: "How many customers are in each city?",
		flat: `SELECT customer_city AS city, count(DISTINCT customer_email)::int AS customers
			FROM staging.flat_sales GROUP BY customer_city ORDER BY customers DESC, city LIMIT 12`,
		normalized: `SELECT city, count(*)::int AS customers FROM customers WHERE org_id = $1 GROUP BY city ORDER BY customers DESC, city LIMIT 12`,
	},
	revenue_by_category: {
		title: "How much revenue does each category make?",
		flat: `SELECT category, sum(quantity * unit_price)::float AS revenue FROM staging.flat_sales GROUP BY category ORDER BY revenue DESC`,
		normalized: `SELECT cat.name AS category, sum(i.quantity * i.unit_price)::float AS revenue
			FROM order_items i
			JOIN products p ON p.org_id = i.org_id AND p.product_id = i.product_id
			JOIN categories cat ON cat.org_id = p.org_id AND cat.category_id = p.category_id
			WHERE i.org_id = $1 GROUP BY cat.name ORDER BY revenue DESC`,
	},
	distinct_products_sold: {
		title: "How many different products did we sell?",
		flat: `SELECT count(DISTINCT product_name)::int AS products FROM staging.flat_sales`,
		normalized: `SELECT count(DISTINCT product_id)::int AS products FROM order_items WHERE org_id = $1`,
	},
};

export async function compareDesigns(db: Queryable, orgId: string, question: CompareId) {
	const c = COMPARISONS[question];
	const flat = (await db.query(c.flat)).rows;
	const normalized = (await db.query(c.normalized, [orgId])).rows;

	// The anomalies the flat design causes, measured on the sample sheet.
	const multi = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM staging.flat_sales WHERE product_name LIKE '% + %'`)).rows[0]!.n;
	const cityDrift = (
		await db.query<{ customer: string; cities: string }>(
			`SELECT customer_email AS customer, string_agg(DISTINCT customer_city, ' / ' ORDER BY customer_city) AS cities
			 FROM staging.flat_sales GROUP BY customer_email HAVING count(DISTINCT customer_city) > 1 ORDER BY customer_email LIMIT 5`,
		)
	).rows;
	const priceDrift = (
		await db.query<{ n: number }>(
			`SELECT count(*)::int AS n FROM (SELECT product_name FROM staging.flat_sales WHERE product_name NOT LIKE '% + %'
			 GROUP BY product_name HAVING count(DISTINCT unit_price) > 1) t`,
		)
	).rows[0]!.n;

	const anomalies = [
		`Update anomaly: ${cityDrift.length} customers (first 5 shown) have more than one city on different rows, e.g. ${cityDrift
			.slice(0, 2)
			.map((r) => `${r.customer}: ${r.cities}`)
			.join("; ")}. The city is stored on every row, so one customer moving, or being typed as "lahore" once, splits them.`,
		`1NF violation: ${multi} rows hold two products in one cell ("A + B") with one summed price, so product and category counts are wrong.`,
		`Price repeated on every row: ${priceDrift} products have more than one price in the sheet, and nothing says which is the current one.`,
	];
	return { question, title: c.title, flat_design_result: flat, normalized_design_result: normalized, anomalies };
}

// ---- production tools (step 6): paginated list, a summary, and a validated write ------------
// Every query below still carries WHERE org_id = $1, as a second line of defense beside the
// forced RLS policies in migration 0006: the data matrix test (test/tenant-isolation.test.ts)
// checks that removing either one still leaves the other blocking a cross-tenant read or write.

export const ListOrdersInput = z.object({
	cursor: z.number().int().min(0).default(0).describe("Start after this order_id; 0 for the first page"),
	limit: z.number().int().min(1).max(50).default(20).describe("Rows per page (max 50)"),
	customer_id: z.number().int().optional().describe("Only this customer's orders"),
});

export async function listOrders(db: Queryable, orgId: string, cursor: number, limit: number, customerId?: number) {
	const params: unknown[] = [orgId, cursor];
	let customerFilter = "";
	if (customerId !== undefined) {
		params.push(customerId);
		customerFilter = ` AND o.customer_id = $${params.length}`;
	}
	params.push(limit + 1); // ask for one extra row, to know if there's a next page
	const { rows } = await db.query<{
		order_id: number;
		order_date: string;
		customer: string;
		item_count: number;
		total: number;
	}>(
		`SELECT o.order_id, o.order_date::text AS order_date, c.name AS customer,
				count(i.*)::int AS item_count, sum(i.quantity * i.unit_price)::float AS total
		 FROM orders o
		 JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
		 JOIN order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
		 WHERE o.org_id = $1 AND o.order_id > $2${customerFilter}
		 GROUP BY o.order_id, o.order_date, c.name
		 ORDER BY o.order_id
		 LIMIT $${params.length}`,
		params,
	);
	const hasMore = rows.length > limit;
	const page = hasMore ? rows.slice(0, limit) : rows;
	return { orders: page, next_cursor: hasMore ? page[page.length - 1]!.order_id : null };
}

export const SalesSummaryInput = z.object({
	group_by: z.enum(["month", "product", "customer"]).describe("How to total the revenue"),
	limit: z.number().int().min(1).max(25).default(10).describe("Rows to return for product/customer grouping"),
});

export async function getSalesSummary(db: Queryable, orgId: string, groupBy: "month" | "product" | "customer", limit: number) {
	if (groupBy === "month") {
		const { rows } = await db.query(
			`SELECT to_char(date_trunc('month', o.order_date), 'YYYY-MM') AS label, sum(i.quantity * i.unit_price)::float AS revenue
			 FROM order_items i JOIN orders o ON o.org_id = i.org_id AND o.order_id = i.order_id
			 WHERE i.org_id = $1 GROUP BY 1 ORDER BY 1`,
			[orgId],
		);
		return { group_by: groupBy, rows };
	}
	if (groupBy === "product") {
		const { rows } = await db.query(
			`SELECT p.name AS label, sum(i.quantity * i.unit_price)::float AS revenue
			 FROM order_items i JOIN products p ON p.org_id = i.org_id AND p.product_id = i.product_id
			 WHERE i.org_id = $1 GROUP BY p.name ORDER BY revenue DESC LIMIT $2`,
			[orgId, limit],
		);
		return { group_by: groupBy, rows };
	}
	const { rows } = await db.query(
		`SELECT c.name AS label, sum(i.quantity * i.unit_price)::float AS revenue
		 FROM order_items i
		 JOIN orders o ON o.org_id = i.org_id AND o.order_id = i.order_id
		 JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
		 WHERE i.org_id = $1 GROUP BY c.name ORDER BY revenue DESC LIMIT $2`,
		[orgId, limit],
	);
	return { group_by: groupBy, rows };
}

export const CreateOrderInput = z.object({
	customer_id: z.number().int().describe("Must be an existing customer of this company"),
	items: z
		.array(
			z.object({
				product_id: z.number().int().describe("Must be an existing product of this company"),
				quantity: z.number().int().min(1).max(10_000),
			}),
		)
		.min(1)
		.max(50)
		.describe("At least one line item"),
});

export class OrderValidationError extends Error {}

// Fully transactional: the customer check, the product/price lookup and every insert happen on
// ONE connection inside the caller's transaction (see forTenant in db.ts), so a failed line item
// rolls back the whole order instead of leaving a half-written one.
export async function createOrder(
	db: Queryable,
	orgId: string,
	customerId: number,
	items: { product_id: number; quantity: number }[],
) {
	const cust = await db.query(`SELECT 1 FROM customers WHERE org_id = $1 AND customer_id = $2`, [orgId, customerId]);
	if (cust.rowCount === 0) throw new OrderValidationError(`No customer ${customerId} in this company.`);

	const productIds = [...new Set(items.map((i) => i.product_id))];
	const prices = await db.query<{ product_id: number; current_price: number }>(
		`SELECT product_id, current_price::float AS current_price FROM products WHERE org_id = $1 AND product_id = ANY($2)`,
		[orgId, productIds],
	);
	const priceOf = new Map(prices.rows.map((r) => [r.product_id, r.current_price]));
	for (const id of productIds) if (!priceOf.has(id)) throw new OrderValidationError(`No product ${id} in this company.`);

	const idRow = await db.query<{ next_order_id: number }>(`SELECT next_order_id($1) AS next_order_id`, [orgId]);
	const orderId = idRow.rows[0]!.next_order_id;

	await db.query(`INSERT INTO orders (org_id, order_id, customer_id, order_date) VALUES ($1, $2, $3, current_date)`, [
		orgId,
		orderId,
		customerId,
	]);
	let lineNo = 1;
	let total = 0;
	for (const item of items) {
		const unitPrice = priceOf.get(item.product_id)!;
		await db.query(
			`INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price) VALUES ($1, $2, $3, $4, $5, $6)`,
			[orgId, orderId, lineNo++, item.product_id, item.quantity, unitPrice],
		);
		total += unitPrice * item.quantity;
	}
	return { order_id: orderId, item_count: items.length, total };
}

// ---- first use of a company -----------------------------------------------------------------
// Copies the sample data into the caller's company if it has none yet. Safe to repeat.
export async function provisionCompany(db: Queryable, orgId: string): Promise<number> {
	const r = await db.query<{ n: number }>("SELECT seed_company($1) AS n", [orgId]);
	return r.rows[0]?.n ?? 0;
}
