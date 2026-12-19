-- Duplicate-booking lookups: one customer, one start date.
CREATE INDEX rental_orders_user_start ON rental_orders(user_id, start_date);

-- Late pickups. late_reason says who caused it: 'customer' (not ready, fee charged) or 'arkbins' (our delay, no fee).
-- late_fee_cents is the pre-tax fee already included in subtotal_cents, tax_cents and total_cents.
ALTER TABLE rental_orders ADD COLUMN late_days INTEGER CHECK(late_days IS NULL OR late_days > 0);
ALTER TABLE rental_orders ADD COLUMN late_reason TEXT CHECK(late_reason IS NULL OR late_reason IN ('customer','arkbins'));
ALTER TABLE rental_orders ADD COLUMN late_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK(late_fee_cents >= 0);

-- Billing trail: who decided a late pickup was the customer's fault, and what it cost.
CREATE TRIGGER audit_order_late AFTER UPDATE OF late_reason ON rental_orders WHEN NEW.late_reason IS NOT NULL AND OLD.late_reason IS NULL BEGIN
 INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,'late_pickup',NEW.updated_by,NEW.request_id,
 json_object('lateDays',NEW.late_days,'lateReason',NEW.late_reason,'lateFeeCents',NEW.late_fee_cents));
END;
