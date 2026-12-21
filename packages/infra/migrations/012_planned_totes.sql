-- Planned new-tote supply. New totes are bought for most orders and reused after pickup, so an
-- order may book against totes that are ordered but not yet on the shelf. Planned units count
-- toward bookings only as shortage cover; `inventory.tote` stays the physical, received count.
CREATE TABLE tote_plan (
 id INTEGER PRIMARY KEY CHECK(id=1),
 -- New totes ordered and not yet received.
 outstanding INTEGER NOT NULL DEFAULT 0 CHECK(outstanding >= 0),
 -- Lifetime total received through receipts, for the ledger.
 received_total INTEGER NOT NULL DEFAULT 0 CHECK(received_total >= 0),
 updated_by TEXT,
 request_id TEXT,
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO tote_plan(id) VALUES (1);

-- One row per physical receipt. The client's id makes a retried or double-submitted receipt a
-- no-op: ON CONFLICT DO NOTHING never fires the trigger below a second time.
CREATE TABLE tote_receipts (
 id TEXT PRIMARY KEY,
 totes INTEGER NOT NULL CHECK(totes BETWEEN 1 AND 10000),
 actor_id TEXT,
 request_id TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- A receipt moves units from planned to physical in the same transaction. Capacity is unchanged
-- by a receipt (planned + physical stays the same); the ledger just shows where the units are.
CREATE TRIGGER tote_receipt_applied AFTER INSERT ON tote_receipts BEGIN
 UPDATE tote_plan SET outstanding=MAX(0,outstanding-NEW.totes),received_total=received_total+NEW.totes,
 updated_by=NEW.actor_id,request_id=NEW.request_id,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=1;
 UPDATE inventory SET total=total+NEW.totes,updated_by=NEW.actor_id,request_id=NEW.request_id,
 updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE sku='tote';
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('inventory','tote','received',NEW.actor_id,NEW.request_id,
 json_object('totes',NEW.totes));
END;

CREATE TRIGGER audit_tote_plan AFTER UPDATE OF outstanding ON tote_plan WHEN OLD.outstanding IS NOT NEW.outstanding BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('inventory','tote_plan','planned',NEW.updated_by,NEW.request_id,
 json_object('from',OLD.outstanding,'to',NEW.outstanding));
END;
