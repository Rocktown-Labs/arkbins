-- Crew logins (apps/server/src/index.ts): drivers and loaders get the crew role, which reaches
-- today's route, Pick & Load and Drop-off but not money, stock or settings. An admin grant wins.
CREATE TABLE crew_grants (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ASSUME: 10 people on staff, working in crews of 2, so 5 crews per delivery window.
-- Only fills the plan while nobody has set it; ops can change it at PATCH /api/admin/crew-plan.
UPDATE crew_plan SET crews = 5, updated_by = 'migration-026' WHERE id = 1 AND crews IS NULL;

-- A reschedule (PATCH /api/orders/:id {action:"reschedule"}) keeps an audit row like a status change.
CREATE TRIGGER audit_order_rescheduled AFTER UPDATE OF start_date, delivery_window ON rental_orders
WHEN OLD.start_date <> NEW.start_date OR OLD.delivery_window <> NEW.delivery_window BEGIN
  INSERT INTO audit_events(entity,entity_id,action,actor_id,request_id,detail) VALUES ('order',NEW.id,'rescheduled',NEW.updated_by,NEW.request_id,
    json_object('fromDate',OLD.start_date,'toDate',NEW.start_date,'fromWindow',OLD.delivery_window,'toWindow',NEW.delivery_window));
END;
