import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { user } from "./auth";

// Postgres-portable billing tables for a later D1 → PlanetScale cutover.
// SQL column names match the D1 migrations exactly so a cutover stays consistent.
// Better Auth subscription columns stay camelCase; pending_orders stay snake_case.

export const subscription = pgTable(
  "subscription",
  {
    id: text("id").primaryKey(),
    plan: text("plan").notNull(),
    referenceId: text("referenceId").notNull(),
    stripeCustomerId: text("stripeCustomerId"),
    stripeSubscriptionId: text("stripeSubscriptionId"),
    status: text("status").notNull().default("incomplete"),
    periodStart: timestamp("periodStart", { withTimezone: true }),
    periodEnd: timestamp("periodEnd", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancelAtPeriodEnd").default(false),
    cancelAt: timestamp("cancelAt", { withTimezone: true }),
    canceledAt: timestamp("canceledAt", { withTimezone: true }),
    endedAt: timestamp("endedAt", { withTimezone: true }),
    seats: integer("seats"),
    trialStart: timestamp("trialStart", { withTimezone: true }),
    trialEnd: timestamp("trialEnd", { withTimezone: true }),
    billingInterval: text("billingInterval"),
    stripeScheduleId: text("stripeScheduleId"),
  },
  (table) => [index("subscription_referenceId_idx").on(table.referenceId)]
);

export const pendingOrders = pgTable(
  "pending_orders",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    kit: text("kit").notNull(),
    weeks: integer("weeks").notNull(),
    totes: integer("totes").notNull(),
    dollies: integer("dollies").notNull(),
    donationTotes: integer("donation_totes").notNull().default(1),
    city: text("city").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    deliveryWindow: text("delivery_window").notNull(),
    deliveryAddress: text("delivery_address").notNull(),
    pickupAddress: text("pickup_address"),
    contactPhone: text("contact_phone").notNull(),
    notes: text("notes"),
    subtotalCents: integer("subtotal_cents").notNull(),
    // Resolved Packing & Loading Help selection JSON ({crew,hours,dayMode,date,window}) or null.
    helpers: text("helpers"),
    laborCents: integer("labor_cents").notNull().default(0),
    taxRateBps: integer("tax_rate_bps"),
    taxCents: integer("tax_cents"),
    totalCents: integer("total_cents"),
    amountCents: integer("amount_cents").notNull(),
    status: text("status").notNull().default("pending"),
    lifecycleStatus: text("lifecycle_status")
      .notNull()
      .default("pending_payment"),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    stripeCustomerId: text("stripe_customer_id"),
    userId: text("user_id").references(() => user.id),
    rentalOrderId: text("rental_order_id"),
    checkoutUrl: text("checkout_url"),
    idempotencyKey: text("idempotency_key"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    magicLinkSentAt: timestamp("magic_link_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("pending_orders_stripe_checkout_session_id_idx").on(
      table.stripeCheckoutSessionId
    ),
    uniqueIndex("pending_orders_idempotency_key_idx").on(table.idempotencyKey),
    index("pending_orders_email_created_at_idx").on(
      table.email,
      table.createdAt
    ),
    index("pending_orders_status_created_at_idx").on(
      table.status,
      table.createdAt
    ),
    index("pending_orders_status_expires_at_idx").on(
      table.status,
      table.expiresAt
    ),
  ]
);
