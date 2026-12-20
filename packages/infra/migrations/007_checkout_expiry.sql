-- Abandoned checkouts expire after 30 minutes so they cannot permanently block rebooking.
-- SQLite cannot alter CHECK constraints in place, so pending_orders is rebuilt.
CREATE TABLE pending_orders_new (
  id TEXT PRIMARY KEY,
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
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','cancelled','expired')),
  stripe_checkout_session_id TEXT UNIQUE,
  stripe_customer_id TEXT,
  user_id TEXT,
  rental_order_id TEXT,
  checkout_url TEXT,
  idempotency_key TEXT UNIQUE,
  expires_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now','+30 minutes')),
  magic_link_sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO pending_orders_new(
  id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,delivery_window,
  delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,
  total_cents,amount_cents,status,stripe_checkout_session_id,stripe_customer_id,user_id,
  rental_order_id,expires_at,created_at,updated_at
)
SELECT
  id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,delivery_window,
  delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,
  total_cents,amount_cents,status,stripe_checkout_session_id,stripe_customer_id,user_id,
  rental_order_id,strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+30 minutes'),created_at,updated_at
FROM pending_orders;
DROP TABLE pending_orders;
ALTER TABLE pending_orders_new RENAME TO pending_orders;
CREATE INDEX pending_orders_email ON pending_orders(email, created_at);
CREATE INDEX pending_orders_status ON pending_orders(status, created_at);
CREATE INDEX pending_orders_expires ON pending_orders(status, expires_at);

-- Concurrent checkout.session.completed deliveries must not insert two rentals.
ALTER TABLE rental_orders ADD COLUMN pending_order_id TEXT;
CREATE UNIQUE INDEX rental_orders_pending_order ON rental_orders(pending_order_id) WHERE pending_order_id IS NOT NULL;
