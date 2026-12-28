/* @jsxImportSource react */
import { Link } from "@react-email/components";

import {
  SUPPORT_EMAIL,
  color,
  firstName,
  linksFor,
  money,
  shortRef,
} from "../brand";
import type { EmailContext } from "../brand";
import { Layout } from "../components/layout";
import { Details, Note, P, PrimaryButton, Title } from "../components/parts";
import type { Detail } from "../components/parts";
import { textLines } from "../text";

export interface ReturnProcessedEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  totes: number;
  returnedTotes: number;
  dollies: number;
  returnedDollies: number;
  lateDays: number;
  lateFeeCents: number;
  totalCents: number | null;
}

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

const missing = (input: ReturnProcessedEmailInput) =>
  [
    input.totes > input.returnedTotes
      ? count(input.totes - input.returnedTotes, "tote", "totes")
      : "",
    input.dollies > input.returnedDollies
      ? count(input.dollies - input.returnedDollies, "dolly", "dollies")
      : "",
  ]
    .filter(Boolean)
    .join(" and ");

const returnedText = (input: ReturnProcessedEmailInput) =>
  [
    `${input.returnedTotes} of ${count(input.totes, "tote", "totes")}`,
    input.dollies > 0
      ? `${input.returnedDollies} of ${count(input.dollies, "dolly", "dollies")}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

const rows = (input: ReturnProcessedEmailInput): Detail[] => [
  { label: "Order", value: shortRef(input.orderId) },
  { label: "Returned", value: returnedText(input) },
  ...(input.lateFeeCents > 0
    ? [
        {
          label: "Late fee",
          value: `${money(input.lateFeeCents)} (${count(input.lateDays, "day", "days")})`,
        },
      ]
    : []),
  ...(input.totalCents === null
    ? []
    : [{ label: "Final total", value: money(input.totalCents) }]),
];

const missingLine = (input: ReturnProcessedEmailInput) => {
  const gone = missing(input);
  return gone
    ? `We are still missing ${gone}. Found them? Write to us at ${SUPPORT_EMAIL} and we will set up a pickup.`
    : "Everything is accounted for. There is nothing else you need to do.";
};

export const returnProcessedSubject = () => "Your ArkBins return is complete";

export const returnProcessedText = (
  input: ReturnProcessedEmailInput,
  ctx?: EmailContext
) => {
  const links = linksFor(ctx);
  return textLines(
    [
      `Hi ${input.customerName},`,
      "",
      `We checked in the return for order ${shortRef(input.orderId)}. Thanks for moving with ArkBins.`,
      "",
      ...rows(input).map((row) => `${row.label}: ${String(row.value)}`),
      "",
      missingLine(input),
      "",
      `View your order: ${links.dashboard}`,
      `Moving again? Book your next rental: ${links.book}`,
    ],
    links
  );
};

export const ReturnProcessedEmail = ({
  input,
  ctx,
}: {
  input: ReturnProcessedEmailInput;
  ctx?: EmailContext;
}) => {
  const links = linksFor(ctx);
  const name = firstName(input.customerName);
  return (
    <Layout
      preview={`We checked in your return for order ${shortRef(input.orderId)}.`}
      ctx={ctx}
      reason="You are getting this because ArkBins collected totes from your rental."
    >
      <Title>Your totes are back with us.</Title>
      <P>
        {name ? `Thanks, ${name}. ` : "Thanks. "}We checked in your return and
        closed out the rental.
      </P>
      <Details rows={rows(input)} />
      <Note>{missingLine(input)}</Note>
      <PrimaryButton href={links.dashboard}>View your order</PrimaryButton>
      <P>
        Moving again, or know someone who is?{" "}
        <Link href={links.book} style={{ color: color.pine, fontWeight: 700 }}>
          Book your next rental
        </Link>
        .
      </P>
    </Layout>
  );
};

const Preview = (props: {
  input?: ReturnProcessedEmailInput;
  ctx?: EmailContext;
}) => (
  <ReturnProcessedEmail
    input={
      props.input ?? {
        email: "jordan@example.com",
        customerName: "Jordan Avery",
        orderId: "49c72270-5b1e-4d0a-9f3c-0f6c1d2e3a4b",
        totes: 20,
        returnedTotes: 20,
        dollies: 2,
        returnedDollies: 2,
        lateDays: 0,
        lateFeeCents: 0,
        totalCents: 37_910,
      }
    }
    ctx={props.ctx}
  />
);

export default Preview;
