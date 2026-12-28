// The one typed Hono RPC client for the ArkBins API. The web app and the native app both
// build their client here, so request and response shapes come straight from the server's
// routes (apps/server/src/index.ts) and are never copied by hand.
import { hc } from "hono/client";
import type { ClientRequestOptions } from "hono/client";
import type { AppType } from "server";
import type { checkoutInput } from "server/src/checkout";
import type { routeInput } from "server/src/radar-route";

export type {
  ClientRequestOptions,
  InferRequestType,
  InferResponseType,
} from "hono/client";
export type { AppType } from "server";

export const createApiClient = (
  baseURL: string,
  options?: ClientRequestOptions
) => hc<AppType>(baseURL, options);

export type ApiClient = ReturnType<typeof createApiClient>;
export type Api = ApiClient["api"];

// Server types the screens share: one definition, re-exported for clients.
export type { Issue, Order } from "server/src/orders";
export type { HelperInput, OrderHelpers } from "server/src/order-policy";
export type { HelperDayMode } from "server/src/helper-pricing";
export {
  HELPER_MAX_CREW,
  HELPER_MAX_HOURS,
  HELPER_MIN_CREW,
  HELPER_MIN_HOURS,
  HELPER_RATE_CENTS,
  helperMinHours,
  laborCentsFor,
} from "server/src/helper-pricing";
export type { Bin, Helper, Move } from "server/src/moves";
export type {
  Dispatch,
  FleetEvent,
  FleetStatus,
  FleetSummary,
  FleetUnit,
  HandoffProof,
  PickupBin,
  PickupState,
  ReceiveMethod,
  Receiving,
  StaffMember,
} from "server/src/dispatch";
export { canonicalBinCode } from "server/src/bin-code";
// Request schemas for the few routes that parse their own body (no Hono validator), so
// callers can type the body with zod's `z.input<...>` instead of copying the shape.
export type CheckoutSchema = typeof checkoutInput;
export type RouteSchema = typeof routeInput;
