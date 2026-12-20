-- Any US city name may be booked, so the six-city CHECK on rental_orders and pending_orders
-- becomes a length bound. The app validates the text; tax stays null for cities without a
-- verified rate. SQLite cannot alter a CHECK in place, so both tables are rebuilt.
--
-- D1 keeps foreign keys on and has no PRAGMA foreign_keys=OFF. Dropping rental_orders while it
-- has children would run an implicit DELETE that cascades away move_setups, so the two child
-- tables are copied aside, dropped, and rebuilt after the parent. Rows are copied before any
-- trigger is recreated, so the copies add no audit_events rows.

-- pending_orders has no dependents: rebuild as in 007.
CREATE TABLE pending_orders_new (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  kit TEXT NOT NULL CHECK(kit IN ('1br','2br','3br','4br')),
  weeks INTEGER NOT NULL CHECK(weeks BETWEEN 1 AND 3),
  totes INTEGER NOT NULL CHECK(totes > 0),
  dollies INTEGER NOT NULL,
  donation_totes INTEGER NOT NULL DEFAULT 1,
  city TEXT NOT NULL CHECK(length(trim(city)) BETWEEN 1 AND 80),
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
  rental_order_id,checkout_url,idempotency_key,expires_at,magic_link_sent_at,created_at,updated_at
)
SELECT
  id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,delivery_window,
  delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,
  total_cents,amount_cents,status,stripe_checkout_session_id,stripe_customer_id,user_id,
  rental_order_id,checkout_url,idempotency_key,expires_at,magic_link_sent_at,created_at,updated_at
FROM pending_orders;
DROP TABLE pending_orders;
ALTER TABLE pending_orders_new RENAME TO pending_orders;
CREATE INDEX pending_orders_email ON pending_orders(email, created_at);
CREATE INDEX pending_orders_status ON pending_orders(status, created_at);
CREATE INDEX pending_orders_expires ON pending_orders(status, expires_at);

-- rental_orders: same columns in the same order, only the city CHECK changes.
CREATE TABLE rental_orders_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  kit TEXT NOT NULL CHECK(kit IN ('1br','2br','3br','4br')),
  weeks INTEGER NOT NULL CHECK(weeks BETWEEN 1 AND 3),
  totes INTEGER NOT NULL CHECK(totes > 0),
  dollies INTEGER NOT NULL,
  donation_totes INTEGER NOT NULL DEFAULT 1,
  city TEXT NOT NULL CHECK(length(trim(city)) BETWEEN 1 AND 80),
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
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  idempotency_key TEXT,
  request_hash TEXT,
  returned_totes INTEGER CHECK(returned_totes IS NULL OR (returned_totes >= 0 AND returned_totes <= totes)),
  returned_dollies INTEGER CHECK(returned_dollies IS NULL OR (returned_dollies >= 0 AND returned_dollies <= dollies)),
  cancelled_at TEXT,
  cancel_reason TEXT,
  updated_by TEXT,
  request_id TEXT,
  late_days INTEGER CHECK(late_days IS NULL OR late_days > 0),
  late_reason TEXT CHECK(late_reason IS NULL OR late_reason IN ('customer','arkbins')),
  late_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK(late_fee_cents >= 0),
  pending_order_id TEXT
);
INSERT INTO rental_orders_new(
  id,user_id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
  delivery_window,delivery_address,pickup_address,contact_phone,notes,subtotal_cents,
  tax_rate_bps,tax_cents,total_cents,status,created_at,updated_at,idempotency_key,request_hash,
  returned_totes,returned_dollies,cancelled_at,cancel_reason,updated_by,request_id,late_days,
  late_reason,late_fee_cents,pending_order_id
)
SELECT
  id,user_id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,
  delivery_window,delivery_address,pickup_address,contact_phone,notes,subtotal_cents,
  tax_rate_bps,tax_cents,total_cents,status,created_at,updated_at,idempotency_key,request_hash,
  returned_totes,returned_dollies,cancelled_at,cancel_reason,updated_by,request_id,late_days,
  late_reason,late_fee_cents,pending_order_id
FROM rental_orders;

-- Set the children aside. Their indexes and triggers go with the DROP and are recreated below.
CREATE TABLE move_setups_009 AS SELECT order_id, setup FROM move_setups;
CREATE TABLE rental_order_issues_009 AS SELECT
  id,order_id,reporter_id,category,bin_code,description,status,resolution,resolved_by,
  resolved_at,created_at,idempotency_key,request_hash,updated_by,request_id
FROM rental_order_issues;
DROP TABLE move_setups;
DROP TABLE rental_order_issues;
DROP TABLE rental_orders;
ALTER TABLE rental_orders_new RENAME TO rental_orders;

CREATE INDEX rental_orders_user ON rental_orders(user_id, created_at);
CREATE INDEX rental_orders_created ON rental_orders(created_at);
CREATE INDEX rental_orders_dates ON rental_orders(status, start_date, end_date);
CREATE UNIQUE INDEX rental_orders_idempotency ON rental_orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX rental_orders_status_created ON rental_orders(status, created_at);
CREATE INDEX rental_orders_shortfall ON rental_orders(id) WHERE status='picked_up' AND (returned_totes<totes OR returned_dollies<dollies);
CREATE INDEX rental_orders_user_start ON rental_orders(user_id, start_date);
CREATE UNIQUE INDEX rental_orders_pending_order ON rental_orders(pending_order_id) WHERE pending_order_id IS NOT NULL;

CREATE TRIGGER audit_order_created AFTER INSERT ON rental_orders BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,'created',NEW.user_id,NEW.request_id,
    json_object('kit',NEW.kit,'weeks',NEW.weeks,'totes',NEW.totes,'dollies',NEW.dollies,'startDate',NEW.start_date,'city',NEW.city));
END;
CREATE TRIGGER audit_order_status AFTER UPDATE OF status ON rental_orders WHEN OLD.status <> NEW.status BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,NEW.status,NEW.updated_by,NEW.request_id,
    json_object('from',OLD.status,'to',NEW.status,'returnedTotes',NEW.returned_totes,'returnedDollies',NEW.returned_dollies,'hasReason',NEW.cancel_reason IS NOT NULL));
END;
CREATE TRIGGER audit_order_late AFTER UPDATE OF late_reason ON rental_orders WHEN NEW.late_reason IS NOT NULL AND OLD.late_reason IS NULL BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,'late_pickup',NEW.updated_by,NEW.request_id,
    json_object('lateDays',NEW.late_days,'lateReason',NEW.late_reason,'lateFeeCents',NEW.late_fee_cents));
END;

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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  idempotency_key TEXT,
  request_hash TEXT,
  updated_by TEXT,
  request_id TEXT
);
INSERT INTO rental_order_issues(
  id,order_id,reporter_id,category,bin_code,description,status,resolution,resolved_by,
  resolved_at,created_at,idempotency_key,request_hash,updated_by,request_id
)
SELECT
  id,order_id,reporter_id,category,bin_code,description,status,resolution,resolved_by,
  resolved_at,created_at,idempotency_key,request_hash,updated_by,request_id
FROM rental_order_issues_009;
CREATE INDEX rental_order_issues_order ON rental_order_issues(order_id, created_at);
CREATE INDEX rental_order_issues_status ON rental_order_issues(status, created_at);
CREATE UNIQUE INDEX rental_order_issues_idempotency ON rental_order_issues(reporter_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX rental_order_issues_created ON rental_order_issues(created_at);
CREATE TRIGGER audit_issue_opened AFTER INSERT ON rental_order_issues BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('issue',NEW.id,'opened',NEW.reporter_id,NEW.request_id,
    json_object('orderId',NEW.order_id,'category',NEW.category,'binCode',NEW.bin_code));
END;
CREATE TRIGGER audit_issue_status AFTER UPDATE OF status ON rental_order_issues WHEN OLD.status <> NEW.status BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('issue',NEW.id,CASE NEW.status WHEN 'resolved' THEN 'resolved' ELSE 'reopened' END,
    NEW.updated_by,NEW.request_id,json_object('orderId',NEW.order_id,'category',NEW.category));
END;

CREATE TABLE move_setups (
  order_id TEXT PRIMARY KEY REFERENCES rental_orders(id) ON DELETE CASCADE,
  setup TEXT NOT NULL CHECK(json_valid(setup))
);
INSERT INTO move_setups(order_id, setup) SELECT order_id, setup FROM move_setups_009;

DROP TABLE move_setups_009;
DROP TABLE rental_order_issues_009;
