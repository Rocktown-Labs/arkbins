-- Packing & Loading Help (labor only, no truck). Helpers are optional on a
-- booking, so existing rows keep helpers NULL and labor_cents 0. helpers stores
-- the resolved selection JSON: {crew,hours,dayMode,date,window}.
ALTER TABLE pending_orders ADD COLUMN helpers TEXT CHECK(helpers IS NULL OR (json_valid(helpers) AND json_type(helpers) = 'object'));
ALTER TABLE pending_orders ADD COLUMN labor_cents INTEGER NOT NULL DEFAULT 0 CHECK(labor_cents >= 0);
ALTER TABLE rental_orders ADD COLUMN helpers TEXT CHECK(helpers IS NULL OR (json_valid(helpers) AND json_type(helpers) = 'object'));
ALTER TABLE rental_orders ADD COLUMN labor_cents INTEGER NOT NULL DEFAULT 0 CHECK(labor_cents >= 0);
