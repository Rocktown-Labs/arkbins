-- Widen delivery_window from 08-18 (5 two-hour windows) to 06-20 (7 two-hour windows:
-- 6 AM to 8 PM Central, Monday-Sunday). SQLite cannot alter a CHECK in place, so
-- pending_orders, rental_orders, and every table referencing rental_orders / order_bins
-- are copied aside, dropped, rebuilt with the widened CHECK, and restored before triggers
-- are recreated (so row copies emit no audit_events or fleet_unit_events).
-- Exact definitions derived from migrations 001-024; only the two delivery_window CHECKs change.

-- pending_orders (35 cols): widen delivery_window CHECK.
CREATE TABLE pending_orders_new (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  kit TEXT NOT NULL CHECK(kit IN ('1br','2br','3br','4br')),
  weeks INTEGER NOT NULL CHECK(weeks BETWEEN 1 AND 4),
  totes INTEGER NOT NULL CHECK(totes > 0),
  dollies INTEGER NOT NULL,
  donation_totes INTEGER NOT NULL DEFAULT 1,
  city TEXT NOT NULL CHECK(length(trim(city)) BETWEEN 1 AND 80),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  delivery_window TEXT NOT NULL CHECK(delivery_window IN ('06-08','08-10','10-12','12-14','14-16','16-18','18-20')),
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
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  simulated INTEGER NOT NULL DEFAULT 0 CHECK(simulated IN (0,1)),
  lifecycle_status TEXT NOT NULL DEFAULT 'pending_payment',
  helpers TEXT CHECK(helpers IS NULL OR (json_valid(helpers) AND json_type(helpers) = 'object')),
  labor_cents INTEGER NOT NULL DEFAULT 0 CHECK(labor_cents >= 0)
);
INSERT INTO pending_orders_new(id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,delivery_window,delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,total_cents,amount_cents,status,stripe_checkout_session_id,stripe_customer_id,user_id,rental_order_id,checkout_url,idempotency_key,expires_at,magic_link_sent_at,created_at,updated_at,simulated,lifecycle_status,helpers,labor_cents)
SELECT id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,delivery_window,delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,total_cents,amount_cents,status,stripe_checkout_session_id,stripe_customer_id,user_id,rental_order_id,checkout_url,idempotency_key,expires_at,magic_link_sent_at,created_at,updated_at,simulated,lifecycle_status,helpers,labor_cents FROM pending_orders;
DROP TABLE pending_orders;
ALTER TABLE pending_orders_new RENAME TO pending_orders;

-- rental_orders (41 cols): widen delivery_window CHECK.
CREATE TABLE rental_orders_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  kit TEXT NOT NULL CHECK(kit IN ('1br','2br','3br','4br')),
  weeks INTEGER NOT NULL CHECK(weeks BETWEEN 1 AND 4),
  totes INTEGER NOT NULL CHECK(totes > 0),
  dollies INTEGER NOT NULL,
  donation_totes INTEGER NOT NULL DEFAULT 1,
  city TEXT NOT NULL CHECK(length(trim(city)) BETWEEN 1 AND 80),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  delivery_window TEXT NOT NULL CHECK(delivery_window IN ('06-08','08-10','10-12','12-14','14-16','16-18','18-20')),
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
  pending_order_id TEXT,
  simulated INTEGER NOT NULL DEFAULT 0 CHECK(simulated IN (0,1)),
  lifecycle_status TEXT NOT NULL DEFAULT 'confirmed',
  helpers TEXT CHECK(helpers IS NULL OR (json_valid(helpers) AND json_type(helpers) = 'object')),
  labor_cents INTEGER NOT NULL DEFAULT 0 CHECK(labor_cents >= 0),
  receive_method TEXT CHECK(receive_method IS NULL OR receive_method IN ('contactless','code','scan')),
  receive_code TEXT CHECK(receive_code IS NULL OR receive_code GLOB '[0-9][0-9][0-9][0-9]')
);
INSERT INTO rental_orders_new(id,user_id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,delivery_window,delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,total_cents,status,created_at,updated_at,idempotency_key,request_hash,returned_totes,returned_dollies,cancelled_at,cancel_reason,updated_by,request_id,late_days,late_reason,late_fee_cents,pending_order_id,simulated,lifecycle_status,helpers,labor_cents,receive_method,receive_code)
SELECT id,user_id,email,kit,weeks,totes,dollies,donation_totes,city,start_date,end_date,delivery_window,delivery_address,pickup_address,contact_phone,notes,subtotal_cents,tax_rate_bps,tax_cents,total_cents,status,created_at,updated_at,idempotency_key,request_hash,returned_totes,returned_dollies,cancelled_at,cancel_reason,updated_by,request_id,late_days,late_reason,late_fee_cents,pending_order_id,simulated,lifecycle_status,helpers,labor_cents,receive_method,receive_code FROM rental_orders;

-- Set all 8 child tables aside. Their indexes and triggers drop with DROP TABLE and are recreated below.
CREATE TABLE rental_order_issues_025 AS SELECT * FROM rental_order_issues;
CREATE TABLE move_setups_025 AS SELECT * FROM move_setups;
CREATE TABLE order_helpers_025 AS SELECT * FROM order_helpers;
CREATE TABLE order_dispatch_025 AS SELECT * FROM order_dispatch;
CREATE TABLE order_bins_025 AS SELECT * FROM order_bins;
CREATE TABLE bin_photos_025 AS SELECT * FROM bin_photos;
CREATE TABLE order_charges_025 AS SELECT * FROM order_charges;
CREATE TABLE order_reviews_025 AS SELECT * FROM order_reviews;

DROP TABLE bin_photos;
DROP TABLE order_bins;
DROP TABLE order_dispatch;
DROP TABLE order_helpers;
DROP TABLE move_setups;
DROP TABLE rental_order_issues;
DROP TABLE order_charges;
DROP TABLE order_reviews;
DROP TABLE rental_orders;
ALTER TABLE rental_orders_new RENAME TO rental_orders;

-- Recreate all 8 child tables with their exact 001-024 definitions and copy rows back before any trigger exists.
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
INSERT INTO rental_order_issues(id,order_id,reporter_id,category,bin_code,description,status,resolution,resolved_by,resolved_at,created_at,idempotency_key,request_hash,updated_by,request_id)
SELECT id,order_id,reporter_id,category,bin_code,description,status,resolution,resolved_by,resolved_at,created_at,idempotency_key,request_hash,updated_by,request_id FROM rental_order_issues_025;

CREATE TABLE move_setups (
  order_id TEXT PRIMARY KEY REFERENCES rental_orders(id) ON DELETE CASCADE,
  setup TEXT NOT NULL CHECK(json_valid(setup))
);
INSERT INTO move_setups(order_id,setup)
SELECT order_id,setup FROM move_setups_025;

CREATE TABLE order_helpers (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES rental_orders(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 60),
  contact TEXT CHECK(contact IS NULL OR length(contact) <= 254),
  member_id TEXT CHECK(member_id IS NULL OR length(member_id) <= 100),
  token_hash TEXT UNIQUE,
  expires_at TEXT,
  user_id TEXT,
  accepted_at TEXT,
  revoked_at TEXT,
  created_by TEXT NOT NULL,
  updated_by TEXT,
  request_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK((accepted_at IS NULL) = (user_id IS NULL))
);
INSERT INTO order_helpers(id,order_id,name,contact,member_id,token_hash,expires_at,user_id,accepted_at,revoked_at,created_by,updated_by,request_id,created_at,updated_at)
SELECT id,order_id,name,contact,member_id,token_hash,expires_at,user_id,accepted_at,revoked_at,created_by,updated_by,request_id,created_at,updated_at FROM order_helpers_025;

CREATE TABLE order_dispatch (
 order_id TEXT PRIMARY KEY REFERENCES rental_orders(id) ON DELETE CASCADE,
 driver_id TEXT REFERENCES staff(id),
 loaded_at TEXT,
 en_route_at TEXT,
 arrived_at TEXT,
 dropped_at TEXT,
 handoff TEXT CHECK(handoff IS NULL OR handoff IN ('contactless','handed')),
 verified_codes TEXT CHECK(verified_codes IS NULL OR (json_valid(verified_codes) AND json_type(verified_codes)='array')),
 proof_note TEXT CHECK(proof_note IS NULL OR length(proof_note) <= 500),
 -- R2 key under the PHOTOS bucket; the bucket lifecycle expires it like bin photos.
 proof_photo_key TEXT CHECK(proof_photo_key IS NULL OR length(proof_photo_key) <= 200),
 updated_by TEXT,
 request_id TEXT,
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), customer_received_at TEXT, handoff_proof TEXT
 CHECK(handoff_proof IS NULL OR handoff_proof IN ('photo','code','customer_scan','crew_scan')), arrive_lat REAL CHECK(arrive_lat IS NULL OR arrive_lat BETWEEN -90 AND 90), arrive_lng REAL CHECK(arrive_lng IS NULL OR arrive_lng BETWEEN -180 AND 180), arrive_distance_m INTEGER CHECK(arrive_distance_m IS NULL OR arrive_distance_m >= 0), door_pass TEXT, door_pass_scanned_at TEXT,
 CHECK(en_route_at IS NULL OR loaded_at IS NOT NULL),
 CHECK(arrived_at IS NULL OR en_route_at IS NOT NULL),
 CHECK(dropped_at IS NULL OR arrived_at IS NOT NULL)
);
INSERT INTO order_dispatch(order_id,driver_id,loaded_at,en_route_at,arrived_at,dropped_at,handoff,verified_codes,proof_note,proof_photo_key,updated_by,request_id,updated_at,customer_received_at,handoff_proof,arrive_lat,arrive_lng,arrive_distance_m,door_pass,door_pass_scanned_at)
SELECT order_id,driver_id,loaded_at,en_route_at,arrived_at,dropped_at,handoff,verified_codes,proof_note,proof_photo_key,updated_by,request_id,updated_at,customer_received_at,handoff_proof,arrive_lat,arrive_lng,arrive_distance_m,door_pass,door_pass_scanned_at FROM order_dispatch_025;

CREATE TABLE order_bins (
  order_id TEXT NOT NULL REFERENCES rental_orders(id) ON DELETE CASCADE,
  code TEXT NOT NULL CHECK(code GLOB 'BIN-[0-9][0-9][0-9]' OR code GLOB 'DON-[0-9][0-9]'),
  label TEXT CHECK(label IS NULL OR length(label) <= 80),
  room TEXT CHECK(room IS NULL OR length(room) <= 100),
  assignee_id TEXT CHECK(assignee_id IS NULL OR length(assignee_id) <= 100),
  status TEXT NOT NULL DEFAULT 'empty' CHECK(status IN ('empty','packing','packed','unpacked')),
  items TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(items) AND json_type(items) = 'array'),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  added_by TEXT NOT NULL,
  updated_by TEXT,
  request_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), picked_up_at TEXT, picked_up_by TEXT,
  PRIMARY KEY (order_id, code)
);
INSERT INTO order_bins(order_id,code,label,room,assignee_id,status,items,active,added_by,updated_by,request_id,created_at,updated_at,picked_up_at,picked_up_by)
SELECT order_id,code,label,room,assignee_id,status,items,active,added_by,updated_by,request_id,created_at,updated_at,picked_up_at,picked_up_by FROM order_bins_025;

CREATE TABLE bin_photos (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  code TEXT NOT NULL CHECK(code GLOB 'BIN-[0-9][0-9][0-9]' OR code GLOB 'DON-[0-9][0-9]'),
  object_key TEXT NOT NULL UNIQUE CHECK(length(object_key) <= 200),
  content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg','image/png','image/webp')),
  bytes INTEGER NOT NULL CHECK(bytes > 0 AND bytes <= 5242880),
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (order_id, code) REFERENCES order_bins(order_id, code) ON DELETE CASCADE
);
INSERT INTO bin_photos(id,order_id,code,object_key,content_type,bytes,added_by,created_at)
SELECT id,order_id,code,object_key,content_type,bytes,added_by,created_at FROM bin_photos_025;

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
INSERT INTO order_charges(id,order_id,kind,bin_code,description,amount_cents,status,stripe_checkout_session_id,stripe_payment_intent_id,checkout_url,tax_cents,total_cents,created_by,created_at,paid_at)
SELECT id,order_id,kind,bin_code,description,amount_cents,status,stripe_checkout_session_id,stripe_payment_intent_id,checkout_url,tax_cents,total_cents,created_by,created_at,paid_at FROM order_charges_025;

CREATE TABLE order_reviews (
  order_id TEXT PRIMARY KEY REFERENCES rental_orders(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT CHECK(comment IS NULL OR length(comment) <= 2000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO order_reviews(order_id,rating,comment,created_at,updated_at)
SELECT order_id,rating,comment,created_at,updated_at FROM order_reviews_025;

DROP TABLE order_reviews_025;
DROP TABLE order_charges_025;
DROP TABLE bin_photos_025;
DROP TABLE order_bins_025;
DROP TABLE order_dispatch_025;
DROP TABLE order_helpers_025;
DROP TABLE move_setups_025;
DROP TABLE rental_order_issues_025;

-- Indexes (exact 001-024 set, including order_charges_order and crew-window indexes from 023).
CREATE INDEX bin_photos_bin ON bin_photos(order_id, code, created_at);
CREATE UNIQUE INDEX order_bins_live_code ON order_bins(code) WHERE active = 1;
CREATE INDEX order_bins_order ON order_bins(order_id, room, code);
CREATE INDEX order_charges_order ON order_charges(order_id, created_at);
CREATE INDEX order_dispatch_driver ON order_dispatch(driver_id) WHERE driver_id IS NOT NULL;
CREATE UNIQUE INDEX order_helpers_member ON order_helpers(order_id, user_id) WHERE user_id IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX order_helpers_order ON order_helpers(order_id, created_at);
CREATE INDEX order_helpers_user ON order_helpers(user_id) WHERE user_id IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX pending_orders_email ON pending_orders(email, created_at);
CREATE INDEX pending_orders_end_window ON pending_orders(end_date, delivery_window);
CREATE INDEX pending_orders_expires ON pending_orders(status, expires_at);
CREATE INDEX pending_orders_start_window ON pending_orders(start_date, delivery_window);
CREATE INDEX pending_orders_status ON pending_orders(status, created_at);
CREATE INDEX rental_order_issues_created ON rental_order_issues(created_at);
CREATE UNIQUE INDEX rental_order_issues_idempotency ON rental_order_issues(reporter_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX rental_order_issues_order ON rental_order_issues(order_id, created_at);
CREATE INDEX rental_order_issues_status ON rental_order_issues(status, created_at);
CREATE INDEX rental_orders_created ON rental_orders(created_at);
CREATE INDEX rental_orders_dates ON rental_orders(status, start_date, end_date);
CREATE INDEX rental_orders_end_window ON rental_orders(end_date, delivery_window);
CREATE UNIQUE INDEX rental_orders_idempotency ON rental_orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX rental_orders_pending_order ON rental_orders(pending_order_id) WHERE pending_order_id IS NOT NULL;
CREATE INDEX rental_orders_shortfall ON rental_orders(id) WHERE status='picked_up' AND (returned_totes<totes OR returned_dollies<dollies);
CREATE INDEX rental_orders_start_window ON rental_orders(start_date, delivery_window);
CREATE INDEX rental_orders_status_created ON rental_orders(status, created_at);
CREATE INDEX rental_orders_user ON rental_orders(user_id, created_at);
CREATE INDEX rental_orders_user_start ON rental_orders(user_id, start_date);

-- Triggers (exact 001-024 set).
CREATE TRIGGER audit_bin_added AFTER INSERT ON order_bins BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.order_id,'bin_added',NEW.added_by,NEW.request_id,
    json_object('code',NEW.code));
END;
CREATE TRIGGER fleet_unit_dispatch AFTER INSERT ON order_bins
WHEN EXISTS (SELECT 1 FROM fleet_units WHERE code=NEW.code) BEGIN
 INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id) VALUES (NEW.code,'dispatch',
 json_object('orderId',NEW.order_id),NEW.added_by,NEW.request_id);
END;
CREATE TRIGGER audit_dispatch_driver AFTER UPDATE OF driver_id ON order_dispatch
WHEN OLD.driver_id IS NOT NEW.driver_id BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.order_id,'driver_assigned',NEW.updated_by,NEW.request_id,
 json_object('driverId',NEW.driver_id));
END;
CREATE TRIGGER audit_dispatch_driver_new AFTER INSERT ON order_dispatch WHEN NEW.driver_id IS NOT NULL BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.order_id,'driver_assigned',NEW.updated_by,NEW.request_id,
 json_object('driverId',NEW.driver_id));
END;
CREATE TRIGGER audit_dispatch_step AFTER UPDATE ON order_dispatch
WHEN OLD.loaded_at IS NOT NEW.loaded_at OR OLD.en_route_at IS NOT NEW.en_route_at OR OLD.arrived_at IS NOT NEW.arrived_at
  OR OLD.dropped_at IS NOT NEW.dropped_at BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.order_id,
 CASE WHEN OLD.dropped_at IS NOT NEW.dropped_at THEN 'dropped_off' WHEN OLD.arrived_at IS NOT NEW.arrived_at THEN 'arrived'
  WHEN OLD.en_route_at IS NOT NEW.en_route_at THEN 'en_route' WHEN NEW.loaded_at IS NULL THEN 'unloaded' ELSE 'loaded' END,
 NEW.updated_by,NEW.request_id,json_object('handoff',NEW.handoff,'verified',json_array_length(COALESCE(NEW.verified_codes,'[]'))));
END;
CREATE TRIGGER audit_helper_invited AFTER INSERT ON order_helpers BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.order_id,'helper_invited',NEW.created_by,NEW.request_id,
    json_object('helperId',NEW.id));
END;
CREATE TRIGGER audit_helper_joined AFTER UPDATE OF accepted_at ON order_helpers
WHEN OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.order_id,'helper_joined',NEW.user_id,NEW.request_id,
    json_object('helperId',NEW.id));
END;
CREATE TRIGGER audit_helper_revoked AFTER UPDATE OF revoked_at ON order_helpers
WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.order_id,'helper_revoked',NEW.updated_by,NEW.request_id,
    json_object('helperId',NEW.id));
END;
CREATE TRIGGER audit_issue_opened AFTER INSERT ON rental_order_issues BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('issue',NEW.id,'opened',NEW.reporter_id,NEW.request_id,
    json_object('orderId',NEW.order_id,'category',NEW.category,'binCode',NEW.bin_code));
END;
CREATE TRIGGER audit_issue_status AFTER UPDATE OF status ON rental_order_issues WHEN OLD.status <> NEW.status BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('issue',NEW.id,CASE NEW.status WHEN 'resolved' THEN 'resolved' ELSE 'reopened' END,
    NEW.updated_by,NEW.request_id,json_object('orderId',NEW.order_id,'category',NEW.category));
END;
CREATE TRIGGER audit_order_created AFTER INSERT ON rental_orders BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,'created',NEW.user_id,NEW.request_id,
    json_object('kit',NEW.kit,'weeks',NEW.weeks,'totes',NEW.totes,'dollies',NEW.dollies,'startDate',NEW.start_date,'city',NEW.city));
END;
CREATE TRIGGER audit_order_late AFTER UPDATE OF late_reason ON rental_orders WHEN NEW.late_reason IS NOT NULL AND OLD.late_reason IS NULL BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,'late_pickup',NEW.updated_by,NEW.request_id,
    json_object('lateDays',NEW.late_days,'lateReason',NEW.late_reason,'lateFeeCents',NEW.late_fee_cents));
END;
CREATE TRIGGER audit_order_status AFTER UPDATE OF status ON rental_orders WHEN OLD.status <> NEW.status BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,NEW.status,NEW.updated_by,NEW.request_id,
    json_object('from',OLD.status,'to',NEW.status,'returnedTotes',NEW.returned_totes,'returnedDollies',NEW.returned_dollies,'hasReason',NEW.cancel_reason IS NOT NULL));
END;
CREATE TRIGGER fleet_unit_return AFTER UPDATE OF status ON rental_orders
WHEN OLD.status <> NEW.status AND NEW.status = 'picked_up' BEGIN
 INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id)
  SELECT f.code,'return',json_object('orderId',NEW.id),NEW.updated_by,NEW.request_id FROM fleet_units f
  WHERE f.code IN (SELECT code FROM order_bins WHERE order_id=NEW.id);
 UPDATE fleet_units SET status='sanitizing',turns=turns+1,updated_by=NEW.updated_by,request_id=NEW.request_id,
  updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE status='available' AND code IN (SELECT code FROM order_bins WHERE order_id=NEW.id);
END;
CREATE TRIGGER order_bins_release AFTER UPDATE OF status ON rental_orders
WHEN OLD.status <> NEW.status AND NEW.status IN ('picked_up','cancelled') BEGIN
  UPDATE order_bins SET active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE order_id = NEW.id AND active = 1;
END;
