-- 0001: the messy spreadsheet.
-- Stockroom's history arrives as ONE flat table: one row per order line, with the
-- customer's details and the product's details repeated on every row.
-- The data is generated with fixed formulas (no random()), so every run is identical.
CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE staging.flat_sales (
	row_id         integer PRIMARY KEY,
	order_no       text    NOT NULL,
	order_date     date    NOT NULL,
	customer_name  text    NOT NULL,
	customer_email text    NOT NULL,
	customer_city  text    NOT NULL,
	product_name   text    NOT NULL,   -- sometimes SEVERAL products in one cell: "A + B"
	category       text    NOT NULL,
	unit_price     numeric(10,2) NOT NULL,
	quantity       integer NOT NULL
);

WITH cust(n, name, email, city) AS (VALUES
	(1,'Ayesha Khan','ayesha.khan@example.com','Karachi'),(2,'Bilal Ahmed','bilal.ahmed@example.com','Lahore'),
	(3,'Chaudhry Traders','orders@chaudhry-traders.example.com','Faisalabad'),(4,'Dania Malik','dania.malik@example.com','Islamabad'),
	(5,'Essa Brothers','info@essabrothers.example.com','Karachi'),(6,'Fatima Noor','fatima.noor@example.com','Multan'),
	(7,'Gul Mart','buy@gulmart.example.com','Peshawar'),(8,'Hamza Sheikh','hamza.sheikh@example.com','Lahore'),
	(9,'Iqra Stores','hello@iqrastores.example.com','Karachi'),(10,'Junaid Raza','junaid.raza@example.com','Hyderabad'),
	(11,'Kiran Bakery','kiran@kiranbakery.example.com','Lahore'),(12,'Lubna Aslam','lubna.aslam@example.com','Islamabad'),
	(13,'Mehran Cafe','team@mehrancafe.example.com','Karachi'),(14,'Nadia Hussain','nadia.hussain@example.com','Sialkot'),
	(15,'Omar Wholesale','sales@omarwholesale.example.com','Rawalpindi'),(16,'Pari Boutique','pari@pariboutique.example.com','Lahore'),
	(17,'Qasim Electronics','qasim@qasimelec.example.com','Karachi'),(18,'Rabia Tariq','rabia.tariq@example.com','Quetta'),
	(19,'Saad Hardware','saad@saadhardware.example.com','Gujranwala'),(20,'Tahira Foods','tahira@tahirafoods.example.com','Karachi'),
	(21,'Usman Gill','usman.gill@example.com','Lahore'),(22,'Vaneeza Ali','vaneeza.ali@example.com','Islamabad'),
	(23,'Waqar Auto','waqar@waqarauto.example.com','Multan'),(24,'Xenia Gifts','xenia@xeniagifts.example.com','Karachi'),
	(25,'Yasir Imran','yasir.imran@example.com','Bahawalpur'),(26,'Zoya Fabrics','zoya@zoyafabrics.example.com','Faisalabad'),
	(27,'Adeel Stationers','adeel@adeelstationers.example.com','Lahore'),(28,'Bushra Kitchen','bushra@bushrakitchen.example.com','Karachi'),
	(29,'Danish Mobiles','danish@danishmobiles.example.com','Islamabad'),(30,'Erum Care','erum@erumcare.example.com','Karachi'),
	(31,'Farhan Sports','farhan@farhansports.example.com','Sargodha'),(32,'Ghazala Home','ghazala@ghazalahome.example.com','Lahore'),
	(33,'Haris Books','haris@harisbooks.example.com','Karachi'),(34,'Inaya Toys','inaya@inayatoys.example.com','Multan'),
	(35,'Jawad Tools','jawad@jawadtools.example.com','Rawalpindi'),(36,'Komal Fashion','komal@komalfashion.example.com','Lahore'),
	(37,'Luqman Grocers','luqman@luqmangrocers.example.com','Karachi'),(38,'Madiha Decor','madiha@madihadecor.example.com','Islamabad'),
	(39,'Nasir Pharmacy','nasir@nasirpharmacy.example.com','Hyderabad'),(40,'Owais Cycles','owais@owaiscycles.example.com','Lahore')
), prod(n, name, category, price) AS (VALUES
	(1,'Basmati Rice 5kg','Grocery',1450),(2,'Cooking Oil 3L','Grocery',1980),(3,'Tea Leaves 900g','Grocery',1790),(4,'Sugar 5kg','Grocery',720),
	(5,'Wireless Mouse','Electronics',1850),(6,'USB-C Cable','Electronics',590),(7,'Power Bank 10000mAh','Electronics',4200),(8,'Bluetooth Speaker','Electronics',3900),
	(9,'Cotton Kurta','Clothing',2400),(10,'Denim Jeans','Clothing',3100),(11,'Lawn Dupatta','Clothing',1350),(12,'Sports Socks 3-pack','Clothing',480),
	(13,'Steel Water Bottle','Home',990),(14,'Non-stick Pan','Home',2250),(15,'Bed Sheet Set','Home',3400),(16,'LED Bulb 12W','Home',260),
	(17,'A4 Paper Ream','Stationery',1150),(18,'Gel Pens 10-pack','Stationery',340),(19,'Notebook 200 pages','Stationery',280),(20,'Desk Organizer','Stationery',950),
	(21,'Hand Soap 500ml','Personal Care',320),(22,'Shampoo 400ml','Personal Care',690),(23,'Face Wash','Personal Care',540),(24,'Toothpaste 3-pack','Personal Care',460)
), lines AS (
	-- 700 orders, 1 to 3 lines each, spread over 2026-01-01 .. 2026-12-06
	SELECT o AS ord, l AS line_no,
		DATE '2026-01-01' + ((o * 37) % 340) AS order_date,
		((o * 7 + o / 3) % 40) + 1 AS c,
		((o * 5 + l * 11) % 24) + 1 AS p,
		1 + ((o + l) % 4) AS qty
	FROM generate_series(1, 700) AS o, generate_series(1, 3) AS l
	WHERE l <= (o % 3) + 1
), joined AS (
	SELECT ln.*, c.name AS cname, c.email, c.city AS base_city, p.name AS pname, p.category, p.price,
		(ln.ord % 50 = 0 AND ln.line_no = 1) AS is_bundle,
		((((ln.p + 6) % 24) + 1)) AS p2
	FROM lines ln JOIN cust c ON c.n = ln.c JOIN prod p ON p.n = ln.p
)
INSERT INTO staging.flat_sales
SELECT
	row_number() OVER (ORDER BY j.ord, j.line_no),
	'SO-' || lpad(j.ord::text, 5, '0'),
	j.order_date,
	j.cname,
	j.email,
	-- Messy on purpose: some customers are typed in different ways, and a few "moved" mid-year.
	CASE
		WHEN j.c % 9 = 0 AND j.ord % 2 = 1 THEN lower(j.base_city)
		WHEN j.c % 13 = 0 AND j.order_date >= DATE '2026-07-01' THEN 'Dubai'
		ELSE j.base_city
	END,
	-- A few cells hold two products at once: "A + B" (this breaks 1NF).
	CASE WHEN j.is_bundle THEN j.pname || ' + ' || (SELECT name FROM prod WHERE n = j.p2) ELSE j.pname END,
	j.category,
	-- Bundle rows carry the SUM of both prices in one cell. Prices also changed mid-year for some products.
	CASE
		WHEN j.is_bundle THEN j.price + (SELECT price FROM prod WHERE n = j.p2)
		WHEN j.p % 6 = 0 AND j.order_date >= DATE '2026-09-01' THEN round(j.price * 1.10)
		ELSE j.price
	END,
	CASE WHEN j.is_bundle THEN 1 ELSE j.qty END
FROM joined j;
