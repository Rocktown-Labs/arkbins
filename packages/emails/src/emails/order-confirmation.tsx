/* @jsxImportSource react */
import {
  dateText,
  dayText,
  firstName,
  linksFor,
  money,
  piecesText,
  shortRef,
  windowText,
} from "../brand";
import type { EmailContext, Pieces } from "../brand";
import { Layout } from "../components/layout";
import {
  AppBadges,
  Details,
  P,
  PrimaryButton,
  Steps,
  Subtitle,
  Title,
} from "../components/parts";
import type { Detail } from "../components/parts";
import { textLines } from "../text";

export interface OrderConfirmationEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  kitName: string;
  startDate: string;
  endDate: string;
  deliveryAddress: string;
  // "extended" is the same order with a later pickup date.
  variant?: "confirmed" | "extended";
  deliveryWindow?: string;
  pickupAddress?: string;
  pieces?: Pieces;
  totalCents?: number;
  // What the extension itself cost. Only the extended variant uses it.
  extension?: Extension;
}

export interface Extension {
  weeks: number;
  weekCents: number;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
}

const extended = (input: OrderConfirmationEmailInput) =>
  input.variant === "extended";

export const orderConfirmationSubject = (input: OrderConfirmationEmailInput) =>
  extended(input)
    ? "Your ArkBins rental was extended"
    : "Your ArkBins rental is confirmed";

const deliveryLine = (input: OrderConfirmationEmailInput) =>
  input.deliveryWindow
    ? `${dateText(input.startDate)}, ${windowText(input.deliveryWindow)}`
    : dateText(input.startDate);

const weeksText = (weeks: number) =>
  `${weeks} extra week${weeks === 1 ? "" : "s"}`;

// The extension is its own charge, so the email shows that charge and not the
// original booking total.
const extensionRows = (extension?: Extension): Detail[] =>
  extension
    ? [
        {
          label: "Extension",
          value: `${weeksText(extension.weeks)} at ${money(extension.weekCents)}`,
        },
        { label: "Tax", value: money(extension.taxCents) },
        { label: "Charged", value: money(extension.totalCents) },
      ]
    : [];

const detailRows = (input: OrderConfirmationEmailInput): Detail[] => {
  const kit = input.pieces
    ? `${input.kitName} (${piecesText(input.pieces)})`
    : input.kitName;
  const rows: Detail[] = [
    { label: "Order", value: shortRef(input.orderId) },
    { label: "Kit", value: kit },
    { label: "Delivery", value: deliveryLine(input) },
    {
      label: extended(input) ? "New pickup" : "Pickup",
      value: dateText(input.endDate),
    },
    { label: "Address", value: input.deliveryAddress },
  ];
  if (input.pickupAddress && input.pickupAddress !== input.deliveryAddress) {
    rows.push({ label: "Pickup at", value: input.pickupAddress });
  }
  if (extended(input)) {
    rows.push(...extensionRows(input.extension));
  } else if (typeof input.totalCents === "number") {
    rows.push({ label: "Paid", value: money(input.totalCents) });
  }
  return rows;
};

export const orderConfirmationText = (
  input: OrderConfirmationEmailInput,
  ctx?: EmailContext
) => {
  const links = linksFor(ctx);
  const rows = detailRows(input).map(
    (row) => `${row.label}: ${String(row.value)}`
  );
  const intro = extended(input)
    ? `Hi ${input.customerName},\n\nYour ${input.kitName} rental was extended. Your new pickup date is ${dateText(input.endDate)}.`
    : `Hi ${input.customerName},\n\nYour ${input.kitName} rental is confirmed.`;
  return textLines(
    [
      intro,
      "",
      ...rows,
      "",
      `Open your dashboard: ${links.dashboard}`,
      ...(extended(input)
        ? []
        : ["", "We will email you the day before delivery with your window."]),
    ],
    links
  );
};

export const OrderConfirmationEmail = ({
  input,
  ctx,
}: {
  input: OrderConfirmationEmailInput;
  ctx?: EmailContext;
}) => {
  const links = linksFor(ctx);
  const name = firstName(input.customerName);
  const isExtended = extended(input);
  return (
    <Layout
      preview={
        isExtended
          ? `New pickup date: ${dateText(input.endDate)}.`
          : `Order ${shortRef(input.orderId)} is confirmed. Delivery ${dayText(input.startDate)}.`
      }
      ctx={ctx}
      reason="You are getting this because you booked an ArkBins rental."
    >
      <Title>
        {isExtended
          ? "Your rental was extended."
          : `You're booked${name ? `, ${name}` : ""}.`}
      </Title>
      <P>
        {isExtended
          ? `Keep the totes a little longer. Your new pickup day is ${dayText(input.endDate)}.`
          : `We'll bring your ${input.kitName} kit on ${dayText(input.startDate)}. Your order and your bins live in your dashboard.`}
      </P>
      <PrimaryButton href={links.dashboard}>Open your dashboard</PrimaryButton>
      <Details rows={detailRows(input)} />

      {isExtended ? null : (
        <>
          <Subtitle>What happens next</Subtitle>
          <Steps
            items={[
              "The day before delivery, we email you a reminder with your window.",
              "We drop the totes and dollies at your door, ready to pack.",
              "On pickup day, stack the empty totes by the door and we take them away.",
            ]}
          />
        </>
      )}
      <AppBadges links={links} />
    </Layout>
  );
};

const Preview = (props: {
  input?: OrderConfirmationEmailInput;
  ctx?: EmailContext;
}) => (
  <OrderConfirmationEmail
    input={
      props.input ?? {
        email: "jordan@example.com",
        customerName: "Jordan Avery",
        orderId: "49c72270-5b1e-4d0a-9f3c-0f6c1d2e3a4b",
        kitName: "Apartment Move",
        startDate: "2027-06-21",
        endDate: "2027-07-05",
        deliveryWindow: "10-12",
        deliveryAddress: "100 Demo Lane, Searcy, AR 72143",
        pieces: { totes: 20, dollies: 2, donationTotes: 2 },
        totalCents: 37_910,
      }
    }
    ctx={props.ctx}
  />
);

export default Preview;
