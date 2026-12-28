/* @jsxImportSource react */
import {
  SUPPORT_EMAIL,
  dateText,
  firstName,
  linksFor,
  piecesText,
  shortRef,
} from "../brand";
import type { EmailContext, Pieces } from "../brand";
import { Layout } from "../components/layout";
import {
  AppBadges,
  Details,
  Note,
  P,
  PrimaryButton,
  Steps,
  Title,
} from "../components/parts";
import { textLines } from "../text";

export interface TotesDeliveredEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  pieces: Pieces;
  pickupDate: string;
  pickupAddress: string;
  // True once the customer has saved rooms and helpers for this move.
  setupDone: boolean;
}

export const totesDeliveredSubject = () => "Your ArkBins totes are here";

const moveLink = (input: TotesDeliveredEmailInput, ctx?: EmailContext) =>
  `${linksFor(ctx).dashboard}?tab=rentals&order=${encodeURIComponent(input.orderId)}`;

const steps = (input: TotesDeliveredEmailInput) => [
  input.setupDone
    ? "Your rooms and helpers are ready. Open your move any time to change them."
    : "Set up your move: add your rooms and the people helping you pack.",
  "Stick a QR label on each tote. Scan it to set the room and list what is inside.",
  ...(input.pieces.donationTotes > 0
    ? ["Anything you are giving away goes in the red-lid donation bin."]
    : []),
  `On ${dateText(input.pickupDate)}, empty the totes and stack them by the door.`,
];

export const totesDeliveredText = (
  input: TotesDeliveredEmailInput,
  ctx?: EmailContext
) => {
  const links = linksFor(ctx);
  return textLines(
    [
      `Hi ${input.customerName},`,
      "",
      `We dropped off ${piecesText(input.pieces)} for order ${shortRef(input.orderId)}.`,
      "",
      ...steps(input).map((step, i) => `${i + 1}. ${step}`),
      "",
      `${input.setupDone ? "Open your move" : "Set up your move"}: ${moveLink(input, ctx)}`,
      `Pickup: ${dateText(input.pickupDate)} at ${input.pickupAddress}`,
      "",
      `Get the app: ${links.appStore} or ${links.playStore}`,
    ],
    links
  );
};

export const TotesDeliveredEmail = ({
  input,
  ctx,
}: {
  input: TotesDeliveredEmailInput;
  ctx?: EmailContext;
}) => {
  const links = linksFor(ctx);
  const name = firstName(input.customerName);
  return (
    <Layout
      preview={`${piecesText(input.pieces)} are at your door. Here is how to start packing.`}
      ctx={ctx}
      reason="You are getting this because ArkBins delivered totes for your order."
    >
      <Title>Your totes are here.</Title>
      <P>
        {name ? `${name}, w` : "W"}e dropped off {piecesText(input.pieces)}.
        Here is how to get packing.
      </P>
      <Steps items={steps(input)} />
      <PrimaryButton href={moveLink(input, ctx)}>
        {input.setupDone ? "Open your move" : "Set up your move"}
      </PrimaryButton>
      <Details
        rows={[
          { label: "Order", value: shortRef(input.orderId) },
          { label: "Pickup", value: dateText(input.pickupDate) },
          { label: "Address", value: input.pickupAddress },
        ]}
      />
      <Note>
        Need the totes longer? Write to us at {SUPPORT_EMAIL} before pickup day
        and we can add a week.
      </Note>
      <AppBadges links={links} />
    </Layout>
  );
};

const Preview = (props: {
  input?: TotesDeliveredEmailInput;
  ctx?: EmailContext;
}) => (
  <TotesDeliveredEmail
    input={
      props.input ?? {
        email: "jordan@example.com",
        customerName: "Jordan Avery",
        orderId: "49c72270-5b1e-4d0a-9f3c-0f6c1d2e3a4b",
        pieces: { totes: 20, dollies: 2, donationTotes: 1 },
        pickupDate: "2027-07-05",
        pickupAddress: "100 Demo Lane, Searcy, AR 72143",
        setupDone: false,
      }
    }
    ctx={props.ctx}
  />
);

export default Preview;
