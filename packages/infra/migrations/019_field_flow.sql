-- Field flow v2: the customer picks how they receive the delivery, the crew's arrival can carry a
-- location for the geofence, and pickups are counted tote by tote. Every change adds nullable
-- columns, so existing rows and the web field screens keep working unchanged.
--
-- receive_method: chosen by the customer in move setup. 'contactless' needs a drop photo,
-- 'code' needs the 4-digit receive_code from the customer, 'scan' needs the customer to scan one
-- tote from the stack in their own app. NULL keeps the older rule (crew picks the handoff).
ALTER TABLE rental_orders ADD COLUMN receive_method TEXT
 CHECK(receive_method IS NULL OR receive_method IN ('contactless','code','scan'));
ALTER TABLE rental_orders ADD COLUMN receive_code TEXT
 CHECK(receive_code IS NULL OR receive_code GLOB '[0-9][0-9][0-9][0-9]');

-- customer_received_at: the customer scanned a tote at the door ('scan' handoff).
-- handoff_proof: what proved the handoff (photo, code, customer scan, or the crew's door scan alone).
-- arrive_*: where the phone was when the crew arrived, and how far that was from the address.
ALTER TABLE order_dispatch ADD COLUMN customer_received_at TEXT;
ALTER TABLE order_dispatch ADD COLUMN handoff_proof TEXT
 CHECK(handoff_proof IS NULL OR handoff_proof IN ('photo','code','customer_scan','crew_scan'));
ALTER TABLE order_dispatch ADD COLUMN arrive_lat REAL CHECK(arrive_lat IS NULL OR arrive_lat BETWEEN -90 AND 90);
ALTER TABLE order_dispatch ADD COLUMN arrive_lng REAL CHECK(arrive_lng IS NULL OR arrive_lng BETWEEN -180 AND 180);
ALTER TABLE order_dispatch ADD COLUMN arrive_distance_m INTEGER CHECK(arrive_distance_m IS NULL OR arrive_distance_m >= 0);

-- Per-tote pickup: each code is scanned back onto the truck before the pickup can finish.
ALTER TABLE order_bins ADD COLUMN picked_up_at TEXT;
ALTER TABLE order_bins ADD COLUMN picked_up_by TEXT;
