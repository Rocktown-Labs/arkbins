-- Strict rental lifecycle plus append-only order_events, and Stripe webhook
-- deduplication. Types stay portable: TEXT ids, INTEGER unused here, ISO
-- timestamps written by the application.

ALTER TABLE pending_orders ADD COLUMN lifecycle_status TEXT NOT NULL DEFAULT 'pending_payment';
ALTER TABLE rental_orders ADD COLUMN lifecycle_status TEXT NOT NULL DEFAULT 'confirmed';

UPDATE pending_orders SET lifecycle_status = CASE status
  WHEN 'paid' THEN 'confirmed'
  WHEN 'cancelled' THEN 'canceled'
  ELSE 'pending_payment'
END;

UPDATE rental_orders SET lifecycle_status = CASE status
  WHEN 'delivered' THEN 'active_rental'
  WHEN 'picked_up' THEN 'wash_bay'
  WHEN 'cancelled' THEN 'canceled'
  ELSE 'confirmed'
END;

CREATE TABLE stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('received','processed','failed')),
  created_at TEXT NOT NULL,
  processed_at TEXT
);

CREATE TABLE order_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX order_events_order_id_created_at ON order_events(order_id, created_at);
