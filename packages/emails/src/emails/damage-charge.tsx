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

export interface DamageChargeEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  // "damage": a tote came back broken. "missing": it did not come back.
  kind: "damage" | "missing";
  binCode?: string | null;
  description: string;
  amountCents: number;
  // Opens a fresh Stripe Checkout page for this charge.
  payUrl: string;
}

const itemText = (input: DamageChargeEmailInput) =>
  input.binCode ? `Tote ${input.binCode}` : "Tote";

const toteText = (input: DamageChargeEmailInput) =>
  input.binCode ? `tote ${input.binCode}` : "a tote";

const intro = (input: DamageChargeEmailInput) =>
  input.kind === "missing"
    ? `${itemText(input)} from order ${shortRef(input.orderId)} did not come back with the rest of your return.`
    : `We found damage on ${toteText(input)} from order ${shortRef(input.orderId)} when we checked in your return.`;

const rows = (input: DamageChargeEmailInput): Detail[] => [
  { label: "Order", value: shortRef(input.orderId) },
  { label: "Item", value: itemText(input) },
  {
    label: input.kind === "missing" ? "Missing" : "What we found",
    value: input.description,
  },
  { label: "Amount", value: `${money(input.amountCents)} plus tax` },
];

export const damageChargeSubject = (input: DamageChargeEmailInput) =>
  input.kind === "missing"
    ? "A tote from your ArkBins rental is missing"
    : "We found damage on a returned tote";

const disputeLine = `Think this is wrong? Reply to this email or write to ${SUPPORT_EMAIL} and a person will look at it before you pay.`;

export const damageChargeText = (
  input: DamageChargeEmailInput,
  ctx?: EmailContext
) => {
  const links = linksFor(ctx);
  return textLines(
    [
      `Hi ${input.customerName},`,
      "",
      intro(input),
      "",
      ...rows(input).map((row) => `${row.label}: ${String(row.value)}`),
      "",
      `Pay securely: ${input.payUrl}`,
      "Tax is added at checkout.",
      "",
      disputeLine,
      "",
      `View your order: ${links.dashboard}`,
    ],
    links
  );
};

export const DamageChargeEmail = ({
  input,
  ctx,
}: {
  input: DamageChargeEmailInput;
  ctx?: EmailContext;
}) => {
  const links = linksFor(ctx);
  const name = firstName(input.customerName);
  return (
    <Layout
      preview={`${money(input.amountCents)} plus tax for ${toteText(input)} on order ${shortRef(input.orderId)}.`}
      ctx={ctx}
      reason="You are getting this because ArkBins checked in the return for your rental."
    >
      <Title>
        {input.kind === "missing"
          ? "A tote did not come back."
          : "We found damage on a tote."}
      </Title>
      <P>
        {name ? `Hi ${name}. ` : ""}
        {intro(input)}{" "}
        {input.kind === "missing"
          ? "Here is what it costs to replace it."
          : "Here is what we found and what it costs to fix."}
      </P>
      <Details rows={rows(input)} />
      <PrimaryButton href={input.payUrl}>Pay now</PrimaryButton>
      <Note>Tax is added at checkout. {disputeLine}</Note>
      <P>
        Your order and this charge are also in your{" "}
        <Link
          href={links.dashboard}
          style={{ color: color.pine, fontWeight: 700 }}
        >
          dashboard
        </Link>
        .
      </P>
    </Layout>
  );
};

const Preview = (props: {
  input?: DamageChargeEmailInput;
  ctx?: EmailContext;
}) => (
  <DamageChargeEmail
    input={
      props.input ?? {
        email: "jordan@example.com",
        customerName: "Jordan Avery",
        orderId: "49c72270-5b1e-4d0a-9f3c-0f6c1d2e3a4b",
        kind: "damage",
        binCode: "AB-0142",
        description: "Cracked side wall and a broken lid hinge.",
        amountCents: 2500,
        payUrl: "https://arkbins.com/api/charges/pay/preview?t=preview",
      }
    }
    ctx={props.ctx}
  />
);

export default Preview;
