/* @jsxImportSource react */
import { dateText, firstName, linksFor, shortRef } from "../brand";
import type { EmailContext } from "../brand";
import { Layout } from "../components/layout";
import { Details, Note, P, PrimaryButton, Title } from "../components/parts";
import { textLines } from "../text";

export interface PickupNoticeEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  pickupDate: string;
  pickupAddress: string;
  overdue: boolean;
  daysOverdue: number;
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export const pickupNoticeSubject = (input: PickupNoticeEmailInput) =>
  input.overdue ? "ArkBins pickup is overdue" : "ArkBins pickup is today";

const statusLine = (input: PickupNoticeEmailInput) =>
  input.overdue
    ? `This pickup is ${days(input.daysOverdue)} overdue.`
    : "Please empty every tote, close the lids and stack the totes and dollies by the door.";

export const pickupNoticeText = (
  input: PickupNoticeEmailInput,
  ctx?: EmailContext
) => {
  const links = linksFor(ctx);
  return textLines(
    [
      `Hi ${input.customerName},`,
      "",
      `Pickup for order ${shortRef(input.orderId)} is scheduled for ${dateText(input.pickupDate)}.`,
      `Address: ${input.pickupAddress}`,
      statusLine(input),
      "",
      `Need more time? Write to us or open your dashboard: ${links.dashboard}`,
    ],
    links
  );
};

export const PickupNoticeEmail = ({
  input,
  ctx,
}: {
  input: PickupNoticeEmailInput;
  ctx?: EmailContext;
}) => {
  const links = linksFor(ctx);
  const name = firstName(input.customerName);
  const hi = name ? `${name}, ` : "";
  return (
    <Layout
      preview={
        input.overdue
          ? `We still need to collect your bins from ${input.pickupAddress}.`
          : `Stack your empty totes by the door at ${input.pickupAddress}.`
      }
      ctx={ctx}
      reason="You are getting this because you have ArkBins totes out on rental."
    >
      <Title>
        {input.overdue
          ? `Your pickup is ${days(input.daysOverdue)} overdue.`
          : "Pickup day is here."}
      </Title>
      <P>
        {input.overdue
          ? `${hi}we still need to collect the bins. Let us know when they are ready, or tell us if you need them a little longer.`
          : `${hi}stack the empty totes and dollies by the door. We will collect them today.`}
      </P>
      <Details
        rows={[
          { label: "Order", value: shortRef(input.orderId) },
          { label: "Pickup", value: dateText(input.pickupDate) },
          { label: "Address", value: input.pickupAddress },
        ]}
      />
      {input.overdue ? (
        <Note>
          Something came up? Write to us and we will find a pickup time that
          works.
        </Note>
      ) : (
        <Note>
          Please empty every tote and close the lids before we arrive.
        </Note>
      )}
      <PrimaryButton href={links.dashboard}>
        {input.overdue ? "Open your dashboard" : "View your order"}
      </PrimaryButton>
    </Layout>
  );
};

const Preview = (props: {
  input?: PickupNoticeEmailInput;
  ctx?: EmailContext;
}) => (
  <PickupNoticeEmail
    input={
      props.input ?? {
        email: "jordan@example.com",
        customerName: "Jordan Avery",
        orderId: "49c72270-5b1e-4d0a-9f3c-0f6c1d2e3a4b",
        pickupDate: "2027-07-05",
        pickupAddress: "100 Demo Lane, Searcy, AR 72143",
        overdue: false,
        daysOverdue: 0,
      }
    }
    ctx={props.ctx}
  />
);

export default Preview;
