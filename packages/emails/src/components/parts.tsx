/* @jsxImportSource react */
import {
  Button,
  Column,
  Heading,
  Img,
  Link,
  Row,
  Section,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";

import { color, font } from "../brand";
import type { EmailLinks } from "../brand";

export const Title = ({ children }: { children: ReactNode }) => (
  <Heading
    as="h1"
    style={{
      margin: "0 0 12px",
      fontFamily: font.display,
      fontSize: "30px",
      lineHeight: "36px",
      fontWeight: 600,
      letterSpacing: "-0.02em",
      color: color.pine,
    }}
  >
    {children}
  </Heading>
);

export const Subtitle = ({ children }: { children: ReactNode }) => (
  <Heading
    as="h2"
    style={{
      margin: "28px 0 10px",
      fontFamily: font.display,
      fontSize: "20px",
      lineHeight: "26px",
      fontWeight: 600,
      color: color.pine,
    }}
  >
    {children}
  </Heading>
);

export const P = ({
  children,
  muted = false,
}: {
  children: ReactNode;
  muted?: boolean;
}) => (
  <Text
    style={{
      margin: "0 0 16px",
      fontFamily: font.body,
      fontSize: muted ? "14px" : "16px",
      lineHeight: muted ? "22px" : "25px",
      color: muted ? color.pineMuted : color.pineSoft,
    }}
  >
    {children}
  </Text>
);

export const PrimaryButton = ({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) => (
  <Section style={{ margin: "8px 0 20px" }}>
    <Button
      href={href}
      style={{
        backgroundColor: color.pine,
        borderRadius: "10px",
        color: color.cream,
        fontFamily: font.body,
        fontSize: "16px",
        fontWeight: 700,
        lineHeight: "20px",
        padding: "15px 24px",
        textDecoration: "none",
        display: "inline-block",
      }}
    >
      {children}
    </Button>
  </Section>
);

export interface Detail {
  label: string;
  value: ReactNode;
}

// A two-column facts table that stays aligned in every client.
export const Details = ({ rows }: { rows: Detail[] }) => (
  <Section
    style={{
      margin: "4px 0 20px",
      border: `1px solid ${color.creamBorder}`,
      borderRadius: "12px",
      backgroundColor: color.creamBg,
    }}
  >
    {rows.map((row, i) => (
      <Row
        key={row.label}
        style={{
          borderTop: i === 0 ? "none" : `1px solid ${color.creamBorder}`,
        }}
      >
        <Column
          style={{
            width: "112px",
            padding: "12px 0 12px 16px",
            verticalAlign: "top",
            fontFamily: font.body,
            fontSize: "13px",
            lineHeight: "20px",
            fontWeight: 600,
            color: color.pineMuted,
          }}
        >
          {row.label}
        </Column>
        <Column
          style={{
            padding: "12px 16px 12px 8px",
            verticalAlign: "top",
            fontFamily: font.body,
            fontSize: "15px",
            lineHeight: "21px",
            fontWeight: 600,
            color: color.pine,
          }}
        >
          {row.value}
        </Column>
      </Row>
    ))}
  </Section>
);

export const Steps = ({ items }: { items: ReactNode[] }) => (
  <Section style={{ margin: "0 0 8px" }}>
    {items.map((item, i) => (
      <Row key={i} style={{ marginBottom: "10px" }}>
        <Column style={{ width: "34px", verticalAlign: "top" }}>
          <Text
            style={{
              margin: 0,
              width: "24px",
              height: "24px",
              borderRadius: "12px",
              backgroundColor: color.pine,
              color: color.cream,
              fontFamily: font.body,
              fontSize: "13px",
              fontWeight: 700,
              lineHeight: "24px",
              textAlign: "center",
            }}
          >
            {i + 1}
          </Text>
        </Column>
        <Column style={{ verticalAlign: "top" }}>
          <Text
            style={{
              margin: "2px 0 0",
              fontFamily: font.body,
              fontSize: "15px",
              lineHeight: "22px",
              color: color.pineSoft,
            }}
          >
            {item}
          </Text>
        </Column>
      </Row>
    ))}
  </Section>
);

export const Note = ({ children }: { children: ReactNode }) => (
  <Section
    style={{
      margin: "4px 0 16px",
      padding: "14px 16px",
      borderLeft: `4px solid ${color.coral}`,
      backgroundColor: color.creamBg,
      borderRadius: "8px",
    }}
  >
    <Text
      style={{
        margin: 0,
        fontFamily: font.body,
        fontSize: "14px",
        lineHeight: "22px",
        color: color.pineSoft,
      }}
    >
      {children}
    </Text>
  </Section>
);

export const AppBadges = ({ links }: { links: EmailLinks }) => (
  <Section
    style={{
      margin: "24px 0 0",
      paddingTop: "20px",
      borderTop: `1px solid ${color.creamBorder}`,
    }}
  >
    <Text
      style={{
        margin: "0 0 4px",
        fontFamily: font.body,
        fontSize: "15px",
        lineHeight: "22px",
        fontWeight: 700,
        color: color.pine,
      }}
    >
      Get the ArkBins app
    </Text>
    <Text
      style={{
        margin: "0 0 12px",
        fontFamily: font.body,
        fontSize: "14px",
        lineHeight: "21px",
        color: color.pineMuted,
      }}
    >
      Keep your order, delivery window and bins on your phone.
    </Text>
    <Row style={{ width: "auto" }} align="left">
      <Column style={{ paddingRight: "8px" }}>
        <Link href={links.appStore}>
          <Img
            src={links.asset("app-store-badge.png")}
            width="132"
            height="44"
            alt="Download on the App Store"
            style={{ display: "block" }}
          />
        </Link>
      </Column>
      <Column>
        <Link href={links.playStore}>
          <Img
            src={links.asset("google-play-badge.png")}
            width="146"
            height="44"
            alt="Get it on Google Play"
            style={{ display: "block" }}
          />
        </Link>
      </Column>
    </Row>
  </Section>
);

export const FallbackLink = ({ href }: { href: string }) => (
  <Text
    style={{
      margin: "0 0 16px",
      fontFamily: font.body,
      fontSize: "13px",
      lineHeight: "20px",
      color: color.pineMuted,
      wordBreak: "break-all",
    }}
  >
    Button not working? Paste this link into your browser:
    <br />
    <Link href={href} style={{ color: color.pine }}>
      {href}
    </Link>
  </Text>
);
