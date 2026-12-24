import { index, pgTable, text } from "drizzle-orm/pg-core";

// Postgres-portable audit and webhook tables. Timestamps are ISO-8601 strings
// so the same schema can run on D1 today and PlanetScale Postgres later.

export const stripeWebhookEvents = pgTable("stripe_webhook_events", {
  eventId: text("event_id").primaryKey(),
  eventType: text("event_type").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  processedAt: text("processed_at"),
});

export const orderEvents = pgTable(
  "order_events",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id").notNull(),
    fromStatus: text("from_status").notNull(),
    toStatus: text("to_status").notNull(),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    metadataJson: text("metadata_json"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("order_events_order_id_created_at_idx").on(
      table.orderId,
      table.createdAt
    ),
  ]
);
