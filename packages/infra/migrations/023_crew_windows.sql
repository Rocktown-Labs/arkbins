-- Crew time per delivery window (apps/server/src/crew-windows.ts). Each 2-hour window gives every
-- crew 120 minutes; bookings use minutes by kit size. crews NULL means no window limit, which is
-- how booking worked before. drive_minutes is the drive allowance added to every stop.
CREATE TABLE crew_plan (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  crews INTEGER CHECK (crews IS NULL OR crews >= 1),
  drive_minutes INTEGER NOT NULL DEFAULT 20 CHECK (drive_minutes >= 0),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO crew_plan(id) VALUES (1);
CREATE INDEX rental_orders_start_window ON rental_orders(start_date, delivery_window);
CREATE INDEX rental_orders_end_window ON rental_orders(end_date, delivery_window);
CREATE INDEX pending_orders_start_window ON pending_orders(start_date, delivery_window);
CREATE INDEX pending_orders_end_window ON pending_orders(end_date, delivery_window);
