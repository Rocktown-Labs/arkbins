// Plain-language status for the admin tote ledger. Physical totes are on the shelf now; planned
// totes are ordered but not yet received. Only totes beyond the shelf need a planned purchase.
export interface ToteFlow {
  physical: number;
  planned: number;
  received: number;
  peak: number;
  shortfall: number;
  coveredByPlanned: number;
  uncovered: number;
}

export type ToteTone = "ok" | "warn" | "bad";

export const toteSummary = (
  flow: ToteFlow
): { tone: ToteTone; text: string } => {
  if (flow.uncovered > 0) {
    return {
      tone: "bad",
      text: `${flow.uncovered} tote${flow.uncovered === 1 ? "" : "s"} short even with planned supply. Bookings are overbooked.`,
    };
  }
  if (flow.shortfall > 0) {
    return {
      tone: "warn",
      text: `${flow.shortfall} tote${flow.shortfall === 1 ? "" : "s"} beyond shelf stock, covered by ${flow.coveredByPlanned} planned. Receive them as they arrive.`,
    };
  }
  return { tone: "ok", text: "Shelf stock covers peak demand." };
};

// Whole, non-negative counts only: what an admin may type into the plan or receipt fields.
export const parseToteCount = (value: string, max = 100_000) => {
  const trimmed = value.trim();
  if (!/^\d+$/u.test(trimmed)) {
    return null;
  }
  const count = Number(trimmed);
  return count <= max ? count : null;
};
