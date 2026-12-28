-- Staff-raised charges after a return (a damaged or missing tote), paid through a
-- Stripe Checkout link in the damage charge email, and customer reviews from the
-- review request email. Both are new tables, so existing rows are untouched.
CREATE TABLE order_charges (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES rental_orders(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('damage','missing')),
  bin_code TEXT,
  description TEXT NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 500),
  amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 100 AND 100000),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','paid','waived')),
  stripe_checkout_session_id TEXT UNIQUE,
  stripe_payment_intent_id TEXT,
  checkout_url TEXT,
  tax_cents INTEGER,
  total_cents INTEGER,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  paid_at TEXT
);
CREATE INDEX order_charges_order ON order_charges(order_id, created_at);

CREATE TABLE order_reviews (
  order_id TEXT PRIMARY KEY REFERENCES rental_orders(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT CHECK(comment IS NULL OR length(comment) <= 2000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
