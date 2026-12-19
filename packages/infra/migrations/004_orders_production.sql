-- Shared inventory, idempotent retries, fulfillment returns and an audit trail written by triggers,
-- so every status change is audited in the same transaction as the change itself.
CREATE TABLE inventory (
 sku TEXT PRIMARY KEY CHECK(sku IN ('tote','dolly','donation_tote')),
 total INTEGER CHECK(total IS NULL OR total >= 0),
 updated_by TEXT,
 request_id TEXT,
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 -- Only donation totes may be untracked; a NULL tote or dolly total would block every booking.
 CHECK(sku='donation_tote' OR total IS NOT NULL)
);
-- Launch fleet (research-pack.md): 100 totes, 12 dollies. Donation totes are untracked until counted (NULL).
INSERT INTO inventory(sku,total) VALUES ('tote',100),('dolly',12),('donation_tote',NULL);

ALTER TABLE rental_orders ADD COLUMN idempotency_key TEXT;
ALTER TABLE rental_orders ADD COLUMN request_hash TEXT;
ALTER TABLE rental_orders ADD COLUMN returned_totes INTEGER CHECK(returned_totes IS NULL OR (returned_totes >= 0 AND returned_totes <= totes));
ALTER TABLE rental_orders ADD COLUMN returned_dollies INTEGER CHECK(returned_dollies IS NULL OR (returned_dollies >= 0 AND returned_dollies <= dollies));
ALTER TABLE rental_orders ADD COLUMN cancelled_at TEXT;
ALTER TABLE rental_orders ADD COLUMN cancel_reason TEXT;
ALTER TABLE rental_orders ADD COLUMN updated_by TEXT;
ALTER TABLE rental_orders ADD COLUMN request_id TEXT;
CREATE UNIQUE INDEX rental_orders_idempotency ON rental_orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX rental_orders_status_created ON rental_orders(status, created_at);
-- Small: only picked-up orders that came back short. Capacity checks read it on every booking.
CREATE INDEX rental_orders_shortfall ON rental_orders(id) WHERE status='picked_up' AND (returned_totes<totes OR returned_dollies<dollies);

ALTER TABLE rental_order_issues ADD COLUMN idempotency_key TEXT;
ALTER TABLE rental_order_issues ADD COLUMN request_hash TEXT;
ALTER TABLE rental_order_issues ADD COLUMN updated_by TEXT;
ALTER TABLE rental_order_issues ADD COLUMN request_id TEXT;
CREATE UNIQUE INDEX rental_order_issues_idempotency ON rental_order_issues(reporter_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX rental_order_issues_created ON rental_order_issues(created_at);

-- Audit details hold ids, counts and states only: no names, emails, phones, addresses or free text.
CREATE TABLE audit_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 entity TEXT NOT NULL CHECK(entity IN ('order','issue','inventory','ops')),
 entity_id TEXT NOT NULL,
 action TEXT NOT NULL,
 actor_id TEXT,
 request_id TEXT,
 detail TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX audit_events_entity ON audit_events(entity, entity_id, id);
CREATE INDEX audit_events_created ON audit_events(created_at);

CREATE TRIGGER audit_order_created AFTER INSERT ON rental_orders BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,'created',NEW.user_id,NEW.request_id,
 json_object('kit',NEW.kit,'weeks',NEW.weeks,'totes',NEW.totes,'dollies',NEW.dollies,'startDate',NEW.start_date,'city',NEW.city));
END;
CREATE TRIGGER audit_order_status AFTER UPDATE OF status ON rental_orders WHEN OLD.status <> NEW.status BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,NEW.status,NEW.updated_by,NEW.request_id,
 json_object('from',OLD.status,'to',NEW.status,'returnedTotes',NEW.returned_totes,'returnedDollies',NEW.returned_dollies,'hasReason',NEW.cancel_reason IS NOT NULL));
END;
CREATE TRIGGER audit_issue_opened AFTER INSERT ON rental_order_issues BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('issue',NEW.id,'opened',NEW.reporter_id,NEW.request_id,
 json_object('orderId',NEW.order_id,'category',NEW.category,'binCode',NEW.bin_code));
END;
CREATE TRIGGER audit_issue_status AFTER UPDATE OF status ON rental_order_issues WHEN OLD.status <> NEW.status BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('issue',NEW.id,CASE NEW.status WHEN 'resolved' THEN 'resolved' ELSE 'reopened' END,
 NEW.updated_by,NEW.request_id,json_object('orderId',NEW.order_id,'category',NEW.category));
END;
CREATE TRIGGER audit_inventory AFTER UPDATE OF total ON inventory WHEN OLD.total IS NOT NEW.total BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('inventory',NEW.sku,'adjusted',NEW.updated_by,NEW.request_id,
 json_object('from',OLD.total,'to',NEW.total));
END;
