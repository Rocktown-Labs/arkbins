import { createFileRoute } from "@tanstack/react-router";

import { StickerSheet, stickerSettings } from "../components/sticker-sheet";

// Printable, true-size QR bin stickers plus a stacked-totes scan demo. Public: stickers carry
// no customer data, only the bin code and the URL it opens.
// ?start=BIN-040&count=12&don=2&target=here presets the sheet (read on the server too).
const StickersPage = () => <StickerSheet initial={Route.useSearch()} />;

export const Route = createFileRoute("/stickers")({
  component: StickersPage,
  head: () => ({
    meta: [
      { title: "QR bin stickers — ArkBins" },
      { content: "noindex", name: "robots" },
    ],
  }),
  validateSearch: stickerSettings,
});
