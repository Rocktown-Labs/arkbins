/* @jsxImportSource react */
import { Link, Section, Text } from "@react-email/components";

import {
  SUPPORT_EMAIL,
  color,
  firstName,
  font,
  linksFor,
  reviewHref,
  shortRef,
} from "../brand";
import type { EmailContext } from "../brand";
import { Layout } from "../components/layout";
import { Note, P, PrimaryButton, Title } from "../components/parts";
import { textLines } from "../text";

export interface ReviewRequestEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  // Signed link token for the review page. Without it links open an email.
  reviewToken?: string;
}

const RATINGS = [1, 2, 3, 4, 5] as const;

export const reviewRequestSubject = () => "How did your move go?";

export const reviewRequestText = (
  input: ReviewRequestEmailInput,
  ctx?: EmailContext
) => {
  const links = linksFor(ctx);
  return textLines(
    [
      `Hi ${input.customerName},`,
      "",
      `It has been a few days since we picked up the totes for order ${shortRef(input.orderId)}.`,
      "If you have a minute, tell us how the move went. It helps other people moving nearby find us.",
      "",
      `Leave a review: ${reviewHref({ orderId: input.orderId, token: input.reviewToken, ctx })}`,
      "",
      `Something not right? Write to us at ${SUPPORT_EMAIL}.`,
    ],
    links
  );
};

// Five tappable stars. Each opens the review link with that rating attached.
const Stars = ({
  orderId,
  token,
  ctx,
}: {
  orderId: string;
  token?: string;
  ctx?: EmailContext;
}) => (
  <Section style={{ margin: "4px 0 8px", textAlign: "center" }}>
    <Text style={{ margin: 0, lineHeight: "44px" }}>
      {RATINGS.map((rating) => (
        <Link
          key={rating}
          href={reviewHref({ orderId, rating, token, ctx })}
          aria-label={`${rating} star${rating === 1 ? "" : "s"}`}
          style={{
            display: "inline-block",
            width: "44px",
            fontSize: "34px",
            lineHeight: "44px",
            color: color.coral,
            textDecoration: "none",
          }}
        >
          ★
        </Link>
      ))}
    </Text>
    <Text
      style={{
        margin: "2px 0 0",
        fontFamily: font.body,
        fontSize: "13px",
        color: color.pineMuted,
      }}
    >
      Tap a star to rate your rental
    </Text>
  </Section>
);

export const ReviewRequestEmail = ({
  input,
  ctx,
}: {
  input: ReviewRequestEmailInput;
  ctx?: EmailContext;
}) => {
  const name = firstName(input.customerName);
  return (
    <Layout
      preview="Tell us how it went. It takes a minute."
      ctx={ctx}
      reason="You are getting this because you recently finished an ArkBins rental."
    >
      <Title>How did your move go?</Title>
      <P>
        {name ? `${name}, i` : "I"}t has been a few days since we picked up your
        totes. If you have a minute, tell us how it went. It helps other people
        moving nearby find us.
      </P>
      <Stars orderId={input.orderId} token={input.reviewToken} ctx={ctx} />
      <PrimaryButton
        href={reviewHref({
          orderId: input.orderId,
          token: input.reviewToken,
          ctx,
        })}
      >
        Leave a review
      </PrimaryButton>
      <Note>Something not right? Write to us at {SUPPORT_EMAIL}.</Note>
    </Layout>
  );
};

const Preview = (props: {
  input?: ReviewRequestEmailInput;
  ctx?: EmailContext;
}) => (
  <ReviewRequestEmail
    input={
      props.input ?? {
        email: "jordan@example.com",
        customerName: "Jordan Avery",
        orderId: "49c72270-5b1e-4d0a-9f3c-0f6c1d2e3a4b",
        reviewToken: "preview",
      }
    }
    ctx={props.ctx}
  />
);

export default Preview;
