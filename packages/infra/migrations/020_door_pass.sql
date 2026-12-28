-- Scan handoff v2: at the door the crew's phone shows a one-time pass as a QR code. The customer
-- scans it in their app, then one tote, which proves they met the crew. Made on arrival, read
-- only by staff. Nullable, so existing rows and the web field screens keep working.
ALTER TABLE order_dispatch ADD COLUMN door_pass TEXT;
