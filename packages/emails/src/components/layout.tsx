/* @jsxImportSource react */
import {
  Body,
  Column,
  Container,
  Head,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";

import { color, font, linksFor, SUPPORT_EMAIL } from "../brand";
import type { EmailContext } from "../brand";

interface LayoutProps {
  preview: string;
  ctx?: EmailContext;
  // Why this person got the email, shown in the footer.
  reason: string;
  children: ReactNode;
}

const footerLink = {
  color: color.pine,
  fontWeight: 600,
  textDecoration: "underline",
} as const;

const footerText = {
  margin: "0 0 8px",
  fontFamily: font.body,
  fontSize: "13px",
  lineHeight: "20px",
  color: color.pineMuted,
} as const;

export const Layout = ({ preview, ctx, reason, children }: LayoutProps) => {
  const links = linksFor(ctx);
  return (
    <Html lang="en" dir="ltr">
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light" />
      </Head>
      <Preview>{preview}</Preview>
      <Body
        style={{
          margin: 0,
          padding: "32px 12px",
          backgroundColor: color.creamBg,
          fontFamily: font.body,
          color: color.pine,
        }}
      >
        <Container style={{ maxWidth: "560px", width: "100%" }}>
          <Section style={{ padding: "0 4px 20px" }}>
            <Link href={links.site} style={{ textDecoration: "none" }}>
              <Row style={{ width: "auto" }} align="left">
                <Column
                  style={{ verticalAlign: "middle", paddingRight: "10px" }}
                >
                  <Img
                    src={links.asset("arkbins-mark.png")}
                    width="40"
                    height="26"
                    alt=""
                    style={{ display: "block" }}
                  />
                </Column>
                <Column style={{ verticalAlign: "middle" }}>
                  <Img
                    src={links.asset("arkbins-wordmark.png")}
                    width="101"
                    height="22"
                    alt="ArkBins"
                    style={{ display: "block" }}
                  />
                </Column>
              </Row>
            </Link>
          </Section>

          <Section
            style={{
              backgroundColor: color.white,
              border: `1px solid ${color.creamBorder}`,
              borderTop: `6px solid ${color.coral}`,
              borderRadius: "16px",
              padding: "32px 28px 28px",
            }}
          >
            {children}
          </Section>

          <Section style={{ padding: "24px 8px 0" }}>
            <Text style={{ ...footerText, color: color.pine }}>
              <Link href={links.dashboard} style={footerLink}>
                Your dashboard
              </Link>
              {"  ·  "}
              <Link href={links.faq} style={footerLink}>
                Questions
              </Link>
              {"  ·  "}
              <Link href={links.support} style={footerLink}>
                Contact support
              </Link>
            </Text>
            <Text style={footerText}>
              Need a hand? Write to{" "}
              <Link href={links.support} style={{ color: color.pine }}>
                {SUPPORT_EMAIL}
              </Link>{" "}
              and we will get back to you.
            </Text>
            <Text style={footerText}>{reason}</Text>
            <Text style={{ ...footerText, margin: "16px 0 0" }}>
              ArkBins · Reusable moving totes · Searcy, Arkansas
              <br />
              <Link href={links.terms} style={{ color: color.pineMuted }}>
                Terms
              </Link>
              {"  ·  "}
              <Link href={links.privacy} style={{ color: color.pineMuted }}>
                Privacy
              </Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
};
