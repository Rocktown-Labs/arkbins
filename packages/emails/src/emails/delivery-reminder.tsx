/* @jsxImportSource react */
import { dateText, firstName, linksFor, shortRef, windowText } from "../brand";
import type { EmailContext } from "../brand";
import { Layout } from "../components/layout";
import {
  AppBadges,
  Details,
  Note,
  P,
  PrimaryButton,
  Title,
} from "../components/parts";
import { textLines } from "../text";

export interface DeliveryReminderEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  startDate: string;
  deliveryWindow: string;
  deliveryAddress: string;
}

export const deliveryReminderSubject = () =>
  "Your ArkBins totes arrive tomorrow";

export const deliveryReminderText = (
  input: DeliveryReminderEmailInput,
  ctx?: EmailContext
) => {
  const links = linksFor(ctx);
  return textLines(
    [
      `Hi ${input.customerName},`,
      "",
      `Your ArkBins delivery is tomorrow, ${dateText(input.startDate)}, ${windowText(input.deliveryWindow)} Central.`,
      `Order: ${shortRef(input.orderId)}`,
      `Address: ${input.deliveryAddress}`,
      "",
      "Please make sure someone can receive the bins.",
      `Need a different window? Write to us. Your order: ${links.dashboard}`,
    ],
    links
  );
};

export const DeliveryReminderEmail = ({
  input,
  ctx,
}: {
  input: DeliveryReminderEmailInput;
  ctx?: EmailContext;
}) => {
  const links = linksFor(ctx);
  const name = firstName(input.customerName);
  return (
    <Layout
      preview={`We arrive ${windowText(input.deliveryWindow)} Central at ${input.deliveryAddress}.`}
      ctx={ctx}
      reason="You are getting this because you have an ArkBins delivery tomorrow."
    >
      <Title>Your totes arrive tomorrow.</Title>
      <P>
        {name ? `Hi ${name}, w` : "W"}e will be at your door between{" "}
        {windowText(input.deliveryWindow)} Central.
      </P>
      <Details
        rows={[
          { label: "Order", value: shortRef(input.orderId) },
          { label: "Date", value: dateText(input.startDate) },
          {
            label: "Window",
            value: `${windowText(input.deliveryWindow)} Central`,
          },
          { label: "Address", value: input.deliveryAddress },
        ]}
      />
      <Note>
        Someone needs to be home to take the bins. Need a different window?
        Write to us as soon as you can.
      </Note>
      <PrimaryButton href={links.dashboard}>View your order</PrimaryButton>
      <AppBadges links={links} />
    </Layout>
  );
};

const Preview = (props: {
  input?: DeliveryReminderEmailInput;
  ctx?: EmailContext;
}) => (
  <DeliveryReminderEmail
    input={
      props.input ?? {
        email: "jordan@example.com",
        customerName: "Jordan Avery",
        orderId: "49c72270-5b1e-4d0a-9f3c-0f6c1d2e3a4b",
        startDate: "2027-06-21",
        deliveryWindow: "10-12",
        deliveryAddress: "100 Demo Lane, Searcy, AR 72143",
      }
    }
    ctx={props.ctx}
  />
);

export default Preview;
