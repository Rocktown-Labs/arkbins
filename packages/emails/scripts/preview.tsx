// Writes every email (and each variant) to static HTML and TXT files for review.
// Usage: bun scripts/preview.tsx <outDir> [origin] [assetBase]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { DEFAULT_ORIGIN } from "../src/brand";
import {
  renderDamageChargeEmail,
  renderDeliveryReminderEmail,
  renderMagicLinkEmail,
  renderOrderConfirmationEmail,
  renderPickupNoticeEmail,
  renderRefundReceiptEmail,
  renderReturnProcessedEmail,
  renderReviewRequestEmail,
  renderTotesDeliveredEmail,
} from "../src/index";
import type { RenderedEmail } from "../src/index";

const [outDir = "dist/email-previews", origin, assetBase] =
  process.argv.slice(2);
const ctx = { origin, assetBase };
const email = "jordan@example.com";
const orderId = "49c72270-5b1e-4d0a-9f3c-0f6c1d2e3a4b";
const address = "100 Demo Lane, Searcy, AR 72143";

const order = {
  email,
  customerName: "Jordan Avery",
  orderId,
  kitName: "Apartment Move",
  startDate: "2027-06-21",
  endDate: "2027-07-05",
  deliveryWindow: "10-12",
  deliveryAddress: address,
  pieces: { totes: 20, dollies: 2, donationTotes: 2 },
  totalCents: 37_910,
};

const previews: [string, Promise<RenderedEmail>][] = [
  [
    "1-magic-link",
    renderMagicLinkEmail(
      {
        email,
        url: `${origin ?? DEFAULT_ORIGIN}/api/auth/magic-link/verify?token=preview`,
      },
      ctx
    ),
  ],
  ["2-order-confirmed", renderOrderConfirmationEmail(order, ctx)],
  [
    "3-order-extended",
    renderOrderConfirmationEmail(
      {
        ...order,
        variant: "extended",
        endDate: "2027-07-12",
        extension: {
          weeks: 1,
          weekCents: 4999,
          subtotalCents: 4999,
          taxCents: 0,
          totalCents: 4999,
        },
      },
      ctx
    ),
  ],
  [
    "4-delivery-reminder",
    renderDeliveryReminderEmail(
      {
        email,
        customerName: "Jordan Avery",
        orderId,
        startDate: "2027-06-21",
        deliveryWindow: "10-12",
        deliveryAddress: address,
      },
      ctx
    ),
  ],
  [
    "5-pickup-day",
    renderPickupNoticeEmail(
      {
        email,
        customerName: "Jordan Avery",
        orderId,
        pickupDate: "2027-07-05",
        pickupAddress: address,
        overdue: false,
        daysOverdue: 0,
      },
      ctx
    ),
  ],
  [
    "6-pickup-overdue",
    renderPickupNoticeEmail(
      {
        email,
        customerName: "Jordan Avery",
        orderId,
        pickupDate: "2027-07-05",
        pickupAddress: address,
        overdue: true,
        daysOverdue: 2,
      },
      ctx
    ),
  ],
  [
    "7-refund-receipt",
    renderRefundReceiptEmail({ email, orderId, amountCents: 37_910 }, ctx),
  ],
  [
    "8-totes-delivered",
    renderTotesDeliveredEmail(
      {
        email,
        customerName: "Jordan Avery",
        orderId,
        pieces: { totes: 20, dollies: 2, donationTotes: 1 },
        pickupDate: "2027-07-05",
        pickupAddress: address,
        setupDone: false,
      },
      ctx
    ),
  ],
  [
    "9-return-processed",
    renderReturnProcessedEmail(
      {
        email,
        customerName: "Jordan Avery",
        orderId,
        totes: 20,
        returnedTotes: 20,
        dollies: 2,
        returnedDollies: 2,
        lateDays: 0,
        lateFeeCents: 0,
        totalCents: 37_910,
      },
      ctx
    ),
  ],
  [
    "10-return-missing-totes",
    renderReturnProcessedEmail(
      {
        email,
        customerName: "Jordan Avery",
        orderId,
        totes: 20,
        returnedTotes: 18,
        dollies: 2,
        returnedDollies: 2,
        lateDays: 1,
        lateFeeCents: 2500,
        totalCents: 40_410,
      },
      ctx
    ),
  ],
  [
    "11-review-request",
    renderReviewRequestEmail(
      { email, customerName: "Jordan Avery", orderId, reviewToken: "preview" },
      ctx
    ),
  ],
  [
    "12-damage-charge",
    renderDamageChargeEmail(
      {
        email,
        customerName: "Jordan Avery",
        orderId,
        kind: "damage",
        binCode: "AB-0142",
        description: "Cracked side wall and a broken lid hinge.",
        amountCents: 2500,
        payUrl: `${origin ?? DEFAULT_ORIGIN}/api/charges/pay/preview?t=preview`,
      },
      ctx
    ),
  ],
  [
    "13-missing-tote-charge",
    renderDamageChargeEmail(
      {
        email,
        customerName: "Jordan Avery",
        orderId,
        kind: "missing",
        binCode: "AB-0157",
        description: "This tote was not in the stack at pickup.",
        amountCents: 3500,
        payUrl: `${origin ?? DEFAULT_ORIGIN}/api/charges/pay/preview?t=preview`,
      },
      ctx
    ),
  ],
];

mkdirSync(outDir, { recursive: true });
const index: string[] = [];
for (const [name, pending] of previews) {
  // oxlint-disable-next-line no-await-in-loop
  const mail = await pending;
  writeFileSync(path.join(outDir, `${name}.html`), mail.html);
  writeFileSync(
    path.join(outDir, `${name}.txt`),
    `Subject: ${mail.subject}\n\n${mail.text}\n`
  );
  index.push(`${name}\t${mail.subject}`);
}
writeFileSync(path.join(outDir, "index.tsv"), `${index.join("\n")}\n`);
console.info(index.join("\n"));
