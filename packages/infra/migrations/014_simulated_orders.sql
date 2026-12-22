-- Orders placed while checkout runs against the Stripe sandbox. They take no real money, send no
-- customer emails, and stay visibly marked so nobody mistakes them for paid rentals.
ALTER TABLE pending_orders ADD COLUMN simulated INTEGER NOT NULL DEFAULT 0 CHECK(simulated IN (0,1));
ALTER TABLE rental_orders ADD COLUMN simulated INTEGER NOT NULL DEFAULT 0 CHECK(simulated IN (0,1));
