CREATE TABLE IF NOT EXISTS move_setups (
 order_id TEXT PRIMARY KEY REFERENCES rental_orders(id) ON DELETE CASCADE,
 setup TEXT NOT NULL CHECK(json_valid(setup))
);
