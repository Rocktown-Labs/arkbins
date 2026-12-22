-- Dispatch, per-tote fleet tracking and saved customer details.
--
-- staff: the driver roster an admin assigns deliveries to. Roster entries are records, not sign-ins:
-- the admin running the dispatch screens records each field step on the driver's behalf.
CREATE TABLE staff (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 60),
 role TEXT NOT NULL DEFAULT 'driver' CHECK(role IN ('owner','driver')),
 phone TEXT CHECK(phone IS NULL OR length(phone) <= 30),
 vehicle TEXT CHECK(vehicle IS NULL OR length(vehicle) <= 60),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 created_by TEXT NOT NULL,
 updated_by TEXT,
 request_id TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- order_dispatch: one row per order once dispatch touches it. Field steps only move forward
-- (loaded -> on the way -> arrived -> dropped off); the drop-off proof is written in the same
-- batch that marks the order delivered.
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
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 CHECK(en_route_at IS NULL OR loaded_at IS NOT NULL),
 CHECK(arrived_at IS NULL OR en_route_at IS NOT NULL),
 CHECK(dropped_at IS NULL OR arrived_at IS NOT NULL)
);
CREATE INDEX order_dispatch_driver ON order_dispatch(driver_id) WHERE driver_id IS NOT NULL;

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

-- fleet_units: one row per physical tote with a printed sticker. "Out" is not stored: a unit is
-- out while its code is live on an order (order_bins.active=1). Status here is the warehouse state.
-- Registration is optional; codes that were never registered still work on orders.
CREATE TABLE fleet_units (
 code TEXT PRIMARY KEY CHECK(code GLOB 'BIN-[0-9][0-9][0-9]' OR code GLOB 'DON-[0-9][0-9]'),
 status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','sanitizing','warranty','retired')),
 turns INTEGER NOT NULL DEFAULT 0 CHECK(turns >= 0),
 sticker_revision INTEGER NOT NULL DEFAULT 1 CHECK(sticker_revision >= 1),
 receipt_ref TEXT CHECK(receipt_ref IS NULL OR length(receipt_ref) <= 80),
 purchased_on TEXT CHECK(purchased_on IS NULL OR purchased_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
 note TEXT CHECK(note IS NULL OR length(note) <= 500),
 created_by TEXT NOT NULL,
 updated_by TEXT,
 request_id TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX fleet_units_status ON fleet_units(status, code);

CREATE TABLE fleet_unit_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 code TEXT NOT NULL REFERENCES fleet_units(code) ON DELETE CASCADE,
 type TEXT NOT NULL CHECK(type IN ('intake','dispatch','return','sticker','status','note')),
 detail TEXT CHECK(detail IS NULL OR (json_valid(detail))),
 actor_id TEXT,
 request_id TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX fleet_unit_events_code ON fleet_unit_events(code, id);

CREATE TRIGGER fleet_unit_intake AFTER INSERT ON fleet_units BEGIN
 INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id) VALUES (NEW.code,'intake',
 json_object('receiptRef',NEW.receipt_ref),NEW.created_by,NEW.request_id);
END;
CREATE TRIGGER fleet_unit_status AFTER UPDATE OF status ON fleet_units WHEN OLD.status <> NEW.status BEGIN
 INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id) VALUES (NEW.code,'status',
 json_object('from',OLD.status,'to',NEW.status),NEW.updated_by,NEW.request_id);
END;
CREATE TRIGGER fleet_unit_sticker AFTER UPDATE OF sticker_revision ON fleet_units WHEN OLD.sticker_revision <> NEW.sticker_revision BEGIN
 INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id) VALUES (NEW.code,'sticker',
 json_object('revision',NEW.sticker_revision),NEW.updated_by,NEW.request_id);
END;
CREATE TRIGGER fleet_unit_note AFTER UPDATE OF note ON fleet_units WHEN NEW.note IS NOT NULL AND OLD.note IS NOT NEW.note BEGIN
 INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id) VALUES (NEW.code,'note',
 json_object('note',NEW.note),NEW.updated_by,NEW.request_id);
END;
-- A registered tote joining an order is logged on its history.
CREATE TRIGGER fleet_unit_dispatch AFTER INSERT ON order_bins
WHEN EXISTS (SELECT 1 FROM fleet_units WHERE code=NEW.code) BEGIN
 INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id) VALUES (NEW.code,'dispatch',
 json_object('orderId',NEW.order_id),NEW.added_by,NEW.request_id);
END;
-- Picked-up totes go to the wash bay and count a turn. Units in warranty or retired stay put.
CREATE TRIGGER fleet_unit_return AFTER UPDATE OF status ON rental_orders
WHEN OLD.status <> NEW.status AND NEW.status = 'picked_up' BEGIN
 INSERT INTO fleet_unit_events(code,type,detail,actor_id,request_id)
  SELECT f.code,'return',json_object('orderId',NEW.id),NEW.updated_by,NEW.request_id FROM fleet_units f
  WHERE f.code IN (SELECT code FROM order_bins WHERE order_id=NEW.id);
 UPDATE fleet_units SET status='sanitizing',turns=turns+1,updated_by=NEW.updated_by,request_id=NEW.request_id,
  updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE status='available' AND code IN (SELECT code FROM order_bins WHERE order_id=NEW.id);
END;

-- customer_profiles: the address and phone a customer saved for their next booking.
CREATE TABLE customer_profiles (
 user_id TEXT PRIMARY KEY,
 street TEXT CHECK(street IS NULL OR length(street) <= 120),
 unit TEXT CHECK(unit IS NULL OR length(unit) <= 40),
 city TEXT CHECK(city IS NULL OR length(city) <= 60),
 zip TEXT CHECK(zip IS NULL OR zip GLOB '[0-9][0-9][0-9][0-9][0-9]'),
 phone TEXT CHECK(phone IS NULL OR length(phone) <= 30),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
