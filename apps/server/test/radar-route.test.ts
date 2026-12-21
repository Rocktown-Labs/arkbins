import { expect, test } from "bun:test";

import { routeFee } from "../src/radar-route";

test("long-distance pickup applies only above 50 driving miles", () => {
  expect(routeFee(0)).toBe(false);
  expect(routeFee(80_467.2)).toBe(false);
  expect(routeFee(80_468)).toBe(true);
});
