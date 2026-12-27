/* @jsxImportSource react */
import { linksFor, MAGIC_LINK_MINUTES } from "../brand";
import type { EmailContext } from "../brand";
import { Layout } from "../components/layout";
import {
  FallbackLink,
  Note,
  P,
  PrimaryButton,
  Title,
} from "../components/parts";
import { textLines } from "../text";

export interface MagicLinkEmailInput {
  email: string;
  url: string;
}

export const magicLinkSubject = () => "Your ArkBins sign-in link";

export const magicLinkText = (
  input: MagicLinkEmailInput,
  ctx?: EmailContext
) => {
  const links = linksFor(ctx);
  return textLines(
    [
      "Sign in to ArkBins",
      "",
      `Open this link to get into your dashboard. It works once and expires in ${MAGIC_LINK_MINUTES} minutes.`,
      "",
      input.url,
      "",
      "If you did not ask for this, you can ignore this email. Nobody can sign in without the link.",
    ],
    links
  );
};

export const MagicLinkEmail = ({
  input,
  ctx,
}: {
  input: MagicLinkEmailInput;
  ctx?: EmailContext;
}) => (
  <Layout
    preview="Your one-time link to open your ArkBins dashboard."
    ctx={ctx}
    reason={`You are getting this because someone asked to sign in to ArkBins as ${input.email}.`}
  >
    <Title>Sign in to ArkBins</Title>
    <P>
      Tap the button to open your dashboard. The link works once and expires in{" "}
      {MAGIC_LINK_MINUTES} minutes.
    </P>
    <PrimaryButton href={input.url}>Open your dashboard</PrimaryButton>
    <FallbackLink href={input.url} />
    <Note>
      Did not ask for this? You can ignore this email. Nobody can sign in
      without the link.
    </Note>
  </Layout>
);

const Preview = (props: {
  input?: MagicLinkEmailInput;
  ctx?: EmailContext;
}) => (
  <MagicLinkEmail
    input={
      props.input ?? {
        email: "jordan@example.com",
        url: "https://arkbins.com/api/auth/magic-link/verify?token=preview",
      }
    }
    ctx={props.ctx}
  />
);

export default Preview;
