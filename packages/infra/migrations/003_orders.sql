CREATE TABLE rental_orders (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL,
 email TEXT NOT NULL,
 kit TEXT NOT NULL CHECK(kit IN ('1br','2br','3br','4br')),
 weeks INTEGER NOT NULL CHECK(weeks BETWEEN 1 AND 3),
 totes INTEGER NOT NULL CHECK(totes > 0),
 dollies INTEGER NOT NULL,
 donation_totes INTEGER NOT NULL DEFAULT 1,
 city TEXT NOT NULL CHECK(city IN ('Searcy','Beebe','Cabot','Conway','Little Rock','Jonesboro')),
 start_date TEXT NOT NULL,
 end_date TEXT NOT NULL,
 delivery_window TEXT NOT NULL CHECK(delivery_window IN ('08-10','10-12','12-14','14-16','16-18')),
 delivery_address TEXT NOT NULL,
 pickup_address TEXT,
 contact_phone TEXT NOT NULL,
 notes TEXT,
 subtotal_cents INTEGER NOT NULL,
 tax_rate_bps INTEGER,
 tax_cents INTEGER,
 total_cents INTEGER,
 status TEXT NOT NULL DEFAULT 'booked' CHECK(status IN ('booked','delivered','picked_up','cancelled')),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX rental_orders_user ON rental_orders(user_id, created_at);
CREATE INDEX rental_orders_created ON rental_orders(created_at);
CREATE INDEX rental_orders_dates ON rental_orders(status, start_date, end_date);
CREATE TABLE rental_order_issues (
 id TEXT PRIMARY KEY,
 order_id TEXT NOT NULL REFERENCES rental_orders(id),
 reporter_id TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('missing_tote','damaged_tote','delivery','pickup','billing','other')),
 bin_code TEXT,
 description TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
 resolution TEXT,
 resolved_by TEXT,
 resolved_at TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX rental_order_issues_order ON rental_order_issues(order_id, created_at);
CREATE INDEX rental_order_issues_status ON rental_order_issues(status, created_at);
