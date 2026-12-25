import {
  ADDON_PRICING,
  LONG_DISTANCE_FREE_MILES,
  REPLACEMENT_FEES,
  formatPriceCompact,
} from "./bundles";
import {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  HELPER_MIN_HOURS,
  HELPER_RATE,
  helperCrewMinimumNote,
  helperLaborTotal,
} from "./packing-help";

const EXTRA_WEEK = formatPriceCompact(ADDON_PRICING.extraWeek);
const EXTRA_DONATION_BIN = formatPriceCompact(ADDON_PRICING.extraDonationBin);
const OUT_OF_TOWN = formatPriceCompact(ADDON_PRICING.outOfTownMove);
const BIN_FEE = formatPriceCompact(REPLACEMENT_FEES.bin);
const DOLLY_FEE = formatPriceCompact(REPLACEMENT_FEES.dolly);
const BLANKET_FEE = formatPriceCompact(REPLACEMENT_FEES.blanket);
const HELPER_RATE_LABEL = formatPriceCompact(HELPER_RATE);
const HELPER_MIN_TOTAL_1 = formatPriceCompact(
  helperLaborTotal(true, 1, HELPER_MIN_HOURS)
);
const HELPER_MIN_TOTAL_2 = formatPriceCompact(
  helperLaborTotal(true, 2, HELPER_MIN_HOURS)
);
const HELPER_CREW_MINIMUM_CLAUSE = helperCrewMinimumNote
  ? `; ${helperCrewMinimumNote}`
  : "";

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
    a: "Every package includes heavy-duty 27-gallon black bins with yellow snap-on lids, rolling dollies, statewide Arkansas delivery and pickup, a two-week (14-day) rental (or a cheaper 1-week rental), built-in QR bin tracking in ArkBins, and 1 free red-lid donation bin (black bin, red snap-on lid). Apartment, Small Home, and Large Home packages also include moving blankets. All rentals include priority scheduling. Need hands on move day? Add optional nationwide Packing & Loading Help in Extras to pack your home and load both bins and furniture into your own SUV, rental truck, or container (ArkBins does not bring or drive a moving truck).",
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
    a: "Yes. You can move the bins yourself, hire any moving company you like, or add ArkBins Packing & Loading Help right in the Extras step of booking. Our helpers (available nationwide) pack your bins and load both bins and household furniture into your own SUV, rental truck, or container, and the rigid handles and rolling dollies load faster than cardboard.",
  },
  {
    q: "Do ArkBins helpers bring a moving truck?",
    a: "No. Packing & Loading Help is labor only. You bring and drive the SUV, pickup, rental truck (such as U-Haul, Penske, or Budget), or container (such as PODS or U-Box), and our helpers (available nationwide) arrive in their own car.",
  },
  {
    q: "Will helpers load furniture as well as ArkBins bins?",
    a: "Yes. Available nationwide. Helpers pack your home into our black 27-gallon bins with yellow snap-on lids and load both packed bins and household furniture (couches, beds, dressers, tables, and standard appliances) into your vehicle or container.",
  },
  {
    q: "How much does Packing & Loading Help cost?",
    a: `Packing & Loading Help is a flat ${HELPER_RATE_LABEL}/helper-hr with a ${HELPER_MIN_HOURS}-hour minimum (1 helper for ${HELPER_MIN_HOURS} hours is ${HELPER_MIN_TOTAL_1}; 2 helpers for ${HELPER_MIN_HOURS} hours is ${HELPER_MIN_TOTAL_2}). In the Extras step you can book ${HELPER_MIN_CREW} to ${HELPER_MAX_CREW} helpers for ${HELPER_MIN_HOURS} to ${HELPER_MAX_HOURS} hours${HELPER_CREW_MINIMUM_CLAUSE}. Labor is billed as its own line at checkout, separate from bin rental, and tax is calculated at checkout.`,
  },
  {
    q: "Can helpers come on a different day than my bin drop-off?",
    a: "Yes. Inside the Extras step of booking, you can set your helper visit for the same day as bin drop-off or pick another day and a 2-hour arrival window that fits your move.",
  },
  {
    q: "What items are off-limits, and who secures the load for the road?",
    a: "Helpers never drive your vehicle or put your belongings (including filled red-lid donation bins) in their personal cars; set filled donation bins out with your empty bins for ArkBins' scheduled pickup. Pianos, safes, and other very heavy items are excluded. You provide tie-down straps and secure the load before driving.",
  },
];
