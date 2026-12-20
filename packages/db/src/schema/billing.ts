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
// Keep column types explicit: text ids, integer cents, timestamptz, booleans.

export const subscription = pgTable(
  "subscription",
  {
    id: text("id").primaryKey(),
    plan: text("plan").notNull(),
    referenceId: text("reference_id").notNull(),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    status: text("status").notNull().default("incomplete"),
    periodStart: timestamp("period_start", { withTimezone: true }),
    periodEnd: timestamp("period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false),
    cancelAt: timestamp("cancel_at", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    seats: integer("seats"),
    trialStart: timestamp("trial_start", { withTimezone: true }),
    trialEnd: timestamp("trial_end", { withTimezone: true }),
    billingInterval: text("billing_interval"),
    stripeScheduleId: text("stripe_schedule_id"),
  },
  (table) => [index("subscription_reference_id_idx").on(table.referenceId)]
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
    taxRateBps: integer("tax_rate_bps"),
    taxCents: integer("tax_cents"),
    totalCents: integer("total_cents"),
    amountCents: integer("amount_cents").notNull(),
    status: text("status").notNull().default("pending"),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    stripeCustomerId: text("stripe_customer_id"),
    userId: text("user_id").references(() => user.id),
    rentalOrderId: text("rental_order_id"),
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
    index("pending_orders_email_created_at_idx").on(
      table.email,
      table.createdAt
    ),
    index("pending_orders_status_created_at_idx").on(
      table.status,
      table.createdAt
    ),
  ]
);
