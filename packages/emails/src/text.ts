import { SUPPORT_EMAIL } from "./brand";
import type { EmailLinks } from "./brand";

// Shared plain-text footer so every text/plain part carries the same links.
export const textFooter = (links: EmailLinks) =>
  [
    "",
    "--",
    `Your dashboard: ${links.dashboard}`,
    `Questions: ${links.faq}`,
    `Support: ${SUPPORT_EMAIL}`,
    "ArkBins, Searcy, Arkansas",
  ].join("\n");

export const textLines = (lines: string[], links: EmailLinks) =>
  `${lines.join("\n")}\n${textFooter(links)}`;
