-- Scan handoff: when the customer's app read the door pass on the crew's phone. The crew screen
-- folds step 1 ("they scan your code") once this is set and waits on the tote. Nullable.
ALTER TABLE order_dispatch ADD COLUMN door_pass_scanned_at TEXT;
