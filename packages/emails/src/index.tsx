/* @jsxImportSource react */
// ArkBins transactional email. Templates are React Email components; the
// server only sees these async render functions and plain-data inputs.
import { render } from "@react-email/render";
import type { ReactElement } from "react";

import type { EmailContext } from "./brand";
import {
  DamageChargeEmail,
  damageChargeSubject,
  damageChargeText,
} from "./emails/damage-charge";
import type { DamageChargeEmailInput } from "./emails/damage-charge";
import {
  DeliveryReminderEmail,
  deliveryReminderSubject,
  deliveryReminderText,
} from "./emails/delivery-reminder";
import type { DeliveryReminderEmailInput } from "./emails/delivery-reminder";
import {
  MagicLinkEmail,
  magicLinkSubject,
  magicLinkText,
} from "./emails/magic-link";
import type { MagicLinkEmailInput } from "./emails/magic-link";
import {
  OrderConfirmationEmail,
  orderConfirmationSubject,
  orderConfirmationText,
} from "./emails/order-confirmation";
import type { OrderConfirmationEmailInput } from "./emails/order-confirmation";
import {
  PickupNoticeEmail,
  pickupNoticeSubject,
  pickupNoticeText,
} from "./emails/pickup-notice";
import type { PickupNoticeEmailInput } from "./emails/pickup-notice";
import {
  RefundReceiptEmail,
  refundReceiptSubject,
  refundReceiptText,
} from "./emails/refund-receipt";
import type { RefundReceiptEmailInput } from "./emails/refund-receipt";
import {
  ReturnProcessedEmail,
  returnProcessedSubject,
  returnProcessedText,
} from "./emails/return-processed";
import type { ReturnProcessedEmailInput } from "./emails/return-processed";
import {
  ReviewRequestEmail,
  reviewRequestSubject,
  reviewRequestText,
} from "./emails/review-request";
import type { ReviewRequestEmailInput } from "./emails/review-request";
import {
  TotesDeliveredEmail,
  totesDeliveredSubject,
  totesDeliveredText,
} from "./emails/totes-delivered";
import type { TotesDeliveredEmailInput } from "./emails/totes-delivered";

export type { EmailContext } from "./brand";
export { MAGIC_LINK_MINUTES } from "./brand";
export type { DamageChargeEmailInput } from "./emails/damage-charge";
export type { DeliveryReminderEmailInput } from "./emails/delivery-reminder";
export type { MagicLinkEmailInput } from "./emails/magic-link";
export type {
  Extension,
  OrderConfirmationEmailInput,
} from "./emails/order-confirmation";
export type { PickupNoticeEmailInput } from "./emails/pickup-notice";
export type { RefundReceiptEmailInput } from "./emails/refund-receipt";
export type { ReturnProcessedEmailInput } from "./emails/return-processed";
export type { ReviewRequestEmailInput } from "./emails/review-request";
export type { TotesDeliveredEmailInput } from "./emails/totes-delivered";

export interface RenderedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const rendered = async (
  to: string,
  subject: string,
  text: string,
  element: ReactElement
): Promise<RenderedEmail> => ({
  to,
  subject,
  text,
  html: await render(element),
});

export const renderMagicLinkEmail = (
  input: MagicLinkEmailInput,
  ctx?: EmailContext
) =>
  rendered(
    input.email,
    magicLinkSubject(),
    magicLinkText(input, ctx),
    <MagicLinkEmail input={input} ctx={ctx} />
  );

export const renderOrderConfirmationEmail = (
  input: OrderConfirmationEmailInput,
  ctx?: EmailContext
) =>
  rendered(
    input.email,
    orderConfirmationSubject(input),
    orderConfirmationText(input, ctx),
    <OrderConfirmationEmail input={input} ctx={ctx} />
  );

export const renderDeliveryReminderEmail = (
  input: DeliveryReminderEmailInput,
  ctx?: EmailContext
) =>
  rendered(
    input.email,
    deliveryReminderSubject(),
    deliveryReminderText(input, ctx),
    <DeliveryReminderEmail input={input} ctx={ctx} />
  );

export const renderPickupNoticeEmail = (
  input: PickupNoticeEmailInput,
  ctx?: EmailContext
) =>
  rendered(
    input.email,
    pickupNoticeSubject(input),
    pickupNoticeText(input, ctx),
    <PickupNoticeEmail input={input} ctx={ctx} />
  );

export const renderRefundReceiptEmail = (
  input: RefundReceiptEmailInput,
  ctx?: EmailContext
) =>
  rendered(
    input.email,
    refundReceiptSubject(),
    refundReceiptText(input, ctx),
    <RefundReceiptEmail input={input} ctx={ctx} />
  );

export const renderTotesDeliveredEmail = (
  input: TotesDeliveredEmailInput,
  ctx?: EmailContext
) =>
  rendered(
    input.email,
    totesDeliveredSubject(),
    totesDeliveredText(input, ctx),
    <TotesDeliveredEmail input={input} ctx={ctx} />
  );

export const renderReturnProcessedEmail = (
  input: ReturnProcessedEmailInput,
  ctx?: EmailContext
) =>
  rendered(
    input.email,
    returnProcessedSubject(),
    returnProcessedText(input, ctx),
    <ReturnProcessedEmail input={input} ctx={ctx} />
  );

export const renderReviewRequestEmail = (
  input: ReviewRequestEmailInput,
  ctx?: EmailContext
) =>
  rendered(
    input.email,
    reviewRequestSubject(),
    reviewRequestText(input, ctx),
    <ReviewRequestEmail input={input} ctx={ctx} />
  );

export const renderDamageChargeEmail = (
  input: DamageChargeEmailInput,
  ctx?: EmailContext
) =>
  rendered(
    input.email,
    damageChargeSubject(input),
    damageChargeText(input, ctx),
    <DamageChargeEmail input={input} ctx={ctx} />
  );
