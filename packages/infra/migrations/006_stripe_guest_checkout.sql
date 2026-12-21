-- Better Auth Stripe plugin: customer id on the user row. Column name matches
-- Better Auth's D1 adapter (camelCase), same as the existing auth tables.
ALTER TABLE "user" ADD COLUMN "stripeCustomerId" TEXT;

-- Plugin subscription table. ArkBins rentals are one-time Checkout payments;
-- this table exists so billing-portal routes stay available after Stripe is connected.
CREATE TABLE "subscription" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "plan" TEXT NOT NULL,
  "referenceId" TEXT NOT NULL,
  "stripeCustomerId" TEXT,
  "stripeSubscriptionId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'incomplete',
  "periodStart" TEXT,
  "periodEnd" TEXT,
  "cancelAtPeriodEnd" INTEGER DEFAULT 0,
  "cancelAt" TEXT,
  "canceledAt" TEXT,
  "endedAt" TEXT,
  "seats" INTEGER,
  "trialStart" TEXT,
  "trialEnd" TEXT,
  "billingInterval" TEXT,
  "stripeScheduleId" TEXT
);
CREATE INDEX "subscription_referenceId_idx" ON "subscription" ("referenceId");

-- Guest checkout holds a pending rental until Stripe confirms payment.
CREATE TABLE pending_orders (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  kit TEXT NOT NULL CHECK(kit IN ('1br','2br','3br','4br')),
  weeks INTEGER NOT NULL CHECK(weeks BETWEEN 1 AND 3),
  totes INTEGER NOT NULL CHECK(totes > 0),
  dollies INTEGER NOT NULL,
  donation_totes INTEGER NOT NULL DEFAULT 1,
  city TEXT NOT NULL CHECK(city IN ('Searcy','Beebe','Cabot','Conway','Little Rock','Jonesboro')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  delivery_window TEXT NOT NULL CHECK(delivery_window IN ('08-10','10-12','12-14','14-16','16-18')),
  delivery_address TEXT NOT NULL,
  pickup_address TEXT,
  contact_phone TEXT NOT NULL,
  notes TEXT,
  subtotal_cents INTEGER NOT NULL,
  tax_rate_bps INTEGER,
  tax_cents INTEGER,
  total_cents INTEGER,
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','cancelled')),
  stripe_checkout_session_id TEXT UNIQUE,
  stripe_customer_id TEXT,
  user_id TEXT,
  rental_order_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX pending_orders_email ON pending_orders(email, created_at);
CREATE INDEX pending_orders_status ON pending_orders(status, created_at);
