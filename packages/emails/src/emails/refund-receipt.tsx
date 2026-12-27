/* @jsxImportSource react */
import { linksFor, money, shortRef } from "../brand";
import type { EmailContext } from "../brand";
import { Layout } from "../components/layout";
import { Details, P, PrimaryButton, Title } from "../components/parts";
import type { Detail } from "../components/parts";
import { textLines } from "../text";

export interface RefundReceiptEmailInput {
  email: string;
  orderId: string;
  amountCents?: number;
}

export const refundReceiptSubject = () => "Your ArkBins refund receipt";

const rows = (input: RefundReceiptEmailInput): Detail[] => [
  { label: "Order", value: shortRef(input.orderId) },
  ...(typeof input.amountCents === "number"
    ? [{ label: "Refunded", value: money(input.amountCents) }]
    : []),
  { label: "Back to", value: "The card you paid with" },
];

export const refundReceiptText = (
  input: RefundReceiptEmailInput,
  ctx?: EmailContext
) => {
  const links = linksFor(ctx);
  return textLines(
    [
      `Your ArkBins payment for order ${shortRef(input.orderId)} was refunded.`,
      ...rows(input).map((row) => `${row.label}: ${String(row.value)}`),
      "",
      "Banks usually take 5 to 10 business days to show a refund.",
    ],
    links
  );
};

export const RefundReceiptEmail = ({
  input,
  ctx,
}: {
  input: RefundReceiptEmailInput;
  ctx?: EmailContext;
}) => {
  const links = linksFor(ctx);
  return (
    <Layout
      preview={`We refunded your payment for order ${shortRef(input.orderId)}.`}
      ctx={ctx}
      reason="You are getting this because a payment on your ArkBins order was refunded."
    >
      <Title>Your refund is on the way.</Title>
      <P>
        We refunded your payment for order {shortRef(input.orderId)}. Banks
        usually take 5 to 10 business days to show it on your statement.
      </P>
      <Details rows={rows(input)} />
      <PrimaryButton href={links.dashboard}>Open your dashboard</PrimaryButton>
    </Layout>
  );
};

const Preview = (props: {
  input?: RefundReceiptEmailInput;
  ctx?: EmailContext;
}) => (
  <RefundReceiptEmail
    input={
      props.input ?? {
        email: "jordan@example.com",
        orderId: "49c72270-5b1e-4d0a-9f3c-0f6c1d2e3a4b",
        amountCents: 37_910,
      }
    }
    ctx={props.ctx}
  />
);

export default Preview;
