-- QR bin tracking and helper invitations for a customer's move.
--
-- order_bins: a printed sticker (BIN-001..BIN-999 totes, DON-01..DON-99 donation totes) attached
-- to an order, with its room, packer, status and item list. A sticker is live on at most one order
-- at a time; bins are released (active=0) when the order is picked up or cancelled, so the same
-- physical tote can join the next customer's order.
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
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (order_id, code)
);
CREATE UNIQUE INDEX order_bins_live_code ON order_bins(code) WHERE active = 1;
CREATE INDEX order_bins_order ON order_bins(order_id, room, code);

CREATE TRIGGER order_bins_release AFTER UPDATE OF status ON rental_orders
WHEN OLD.status <> NEW.status AND NEW.status IN ('picked_up','cancelled') BEGIN
  UPDATE order_bins SET active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE order_id = NEW.id AND active = 1;
END;
CREATE TRIGGER audit_bin_added AFTER INSERT ON order_bins BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.order_id,'bin_added',NEW.added_by,NEW.request_id,
    json_object('code',NEW.code));
END;

-- order_helpers: people the order owner invites to help pack. The invite link carries a random
-- token; only its SHA-256 is stored, it expires after 7 days and is cleared when accepted or
-- revoked, so a link works once. Nothing is sent from here: the owner copies and shares the link.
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
CREATE UNIQUE INDEX order_helpers_member ON order_helpers(order_id, user_id) WHERE user_id IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX order_helpers_user ON order_helpers(user_id) WHERE user_id IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX order_helpers_order ON order_helpers(order_id, created_at);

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
