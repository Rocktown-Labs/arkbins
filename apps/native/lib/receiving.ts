// How a customer receives a delivery (prototype screen 4b). The crew's drop screen reads the
// same choice from the dispatch record and asks for the matching proof at the door.
import type { ReceiveMethod } from "@arkbins/api-client";

import type { SymbolName } from "@/components/vibrant/kit";

export const RECEIVE_OPTIONS: {
  method: ReceiveMethod;
  title: string;
  body: string;
  icon: SymbolName;
}[] = [
  {
    method: "contactless",
    title: "Leave them at the door",
    body: "No need to be home. The crew sends you a photo of where they left the totes.",
    icon: "camera.fill",
  },
  {
    method: "code",
    title: "Give the crew a code",
    body: "You get a 4-digit code. Read it to the crew when they arrive.",
    icon: "number",
  },
  {
    method: "scan",
    title: "Scan to receive",
    body: "Meet the crew at the door. Scan the code on their phone, then any tote, and you're done.",
    icon: "qrcode.viewfinder",
  },
];

export const receiveOption = (method: ReceiveMethod | null | undefined) =>
  RECEIVE_OPTIONS.find((option) => option.method === method) ?? null;

// The QR on the crew's phone for a scan handoff (lib/crew.ts doorPassQr makes it).
export const isDoorPass = (raw: string) =>
  raw.trim().toUpperCase().startsWith("ARKBINS-DOOR:");
