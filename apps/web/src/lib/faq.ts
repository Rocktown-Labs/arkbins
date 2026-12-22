import {
  ADDON_PRICING,
  LONG_DISTANCE_FREE_MILES,
  REPLACEMENT_FEES,
  formatPriceCompact,
} from "./bundles";

const EXTRA_WEEK = formatPriceCompact(ADDON_PRICING.extraWeek);
const EXTRA_DONATION_BIN = formatPriceCompact(ADDON_PRICING.extraDonationBin);
const OUT_OF_TOWN = formatPriceCompact(ADDON_PRICING.outOfTownMove);
const BIN_FEE = formatPriceCompact(REPLACEMENT_FEES.bin);
const DOLLY_FEE = formatPriceCompact(REPLACEMENT_FEES.dolly);
const BLANKET_FEE = formatPriceCompact(REPLACEMENT_FEES.blanket);

export interface FaqItem {
  q: string;
  a: string;
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    q: "Can you deliver on my move date?",
    a: "You can schedule same-day delivery online while a 2-hour window today hasn’t started yet, otherwise starting tomorrow, and up to 180 days out. Choose a 2-hour delivery window subject to route availability.",
  },
  {
    q: "What is included with every rental?",
    a: "Every package includes heavy-duty 27-gallon bins, rolling dollies, statewide Arkansas delivery and pickup, a two-week (14-day) rental (or a cheaper 1-week rental), built-in QR bin tracking in ArkBins, and 1 free red-lid donation bin. Apartment, Small Home, and Large Home packages also include moving blankets. All rentals include priority scheduling. ArkBins rents and transports the bins; we are not a household moving crew.",
  },
  {
    q: "What if I need extra time beyond two weeks?",
    a: `Extra weeks are ${EXTRA_WEEK} each. You can add a 3rd or 4th week during booking (30 days costs the same as 4 weeks) or extend from your ArkBins account before your scheduled pickup window if a closing or move-in date shifts.`,
  },
  {
    q: "How do payments and deposits work?",
    a: "You pay your full order total (including estimated Arkansas sales and short-term rental tax) at Stripe Checkout to lock in your bins and delivery slot. There is no separate refundable security deposit ($0 refundable deposit).",
  },
  {
    q: "What is your cancellation and rescheduling policy?",
    a: "Because we hold bin inventory and schedule a truck specifically for your date, confirmed bookings are non-refundable. You can reschedule your delivery date at no extra charge with at least 48 hours’ notice, subject to calendar availability.",
  },
  {
    q: "What happens if a bin is damaged or missing?",
    a: `Normal moving scuffs and scratches are expected and never billed. Replacement fees apply only to items that are lost, unreturned, or destroyed beyond normal wear: ${BIN_FEE} per 27-gallon bin, ${DOLLY_FEE} per rolling dolly, and ${BLANKET_FEE} per moving blanket.`,
  },
  {
    q: "How does the free red-lid donation bin work?",
    a: `Every rental includes one red-lid donation bin at no cost, and you can add extra red-lid bins for ${EXTRA_DONATION_BIN} each at checkout. Fill it with clean, gently used, non-hazardous clothing, books, or household items, set it out with your empty moving bins at pickup, and we drop the contents off at a local Arkansas charity. ArkBins does not issue tax appraisal receipts.`,
  },
  {
    q: "Do you deliver outside Little Rock and Northwest Arkansas?",
    a: `Yes. We deliver and pick up anywhere in Arkansas, including Little Rock, Conway, Bentonville, Fayetteville, Rogers, Jonesboro, Fort Smith, Hot Springs, Texarkana, and surrounding towns, subject to route availability. If your pickup address is more than ${LONG_DISTANCE_FREE_MILES} driving miles from your delivery address, a ${OUT_OF_TOWN} long-distance pickup fee applies.`,
  },
  {
    q: "Are the bins sanitized between moves?",
    a: "Yes. Every bin and snap-shut lid is washed, sanitized, dried, and inspected between rentals before it goes out on another move.",
  },
  {
    q: "Can I use ArkBins with movers or a rental truck?",
    a: "Yes. ArkBins supplies and transports the bins, and you move them yourself or with any moving company or rental truck you choose. Movers like them because the rigid handles, uniform stacks, and rolling dollies load faster than cardboard.",
  },
];
