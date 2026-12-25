// Loads one order for the crew screens: the order, the bins scanned onto it, and its
// dispatch record, through the shared typed client (same calls as the website).
import type { Bin, Dispatch, Order } from "@arkbins/api-client";
import { useCallback, useEffect, useState } from "react";

import { api } from "@/lib/api";
import { failure, settle } from "@/lib/http";

export interface FieldData {
  order: Order;
  bins: Bin[];
  dispatch: Dispatch;
}

export const useFieldOrder = (id: string) => {
  const [data, setData] = useState<FieldData>();
  const [state, setState] = useState<"loading" | "ready" | "missing">(
    "loading"
  );
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    const param = { param: { id } };
    void Promise.all([
      settle(api.orders[":id"].$get(param)),
      settle(api.orders[":id"].move.$get(param)),
      settle(api.admin.orders[":id"].dispatch.$get(param)),
    ]).then(([order, move, dispatch]) => {
      if (!active) {
        return null;
      }
      if (order.status === 404) {
        setState("missing");
        return null;
      }
      // A 200 with an empty or non-JSON body settles as ok with a null body.
      if (
        !(
          order.ok &&
          move.ok &&
          dispatch.ok &&
          order.body &&
          move.body &&
          dispatch.body
        )
      ) {
        const failed =
          [order, move, dispatch].find((r) => !(r.ok && r.body)) ?? order;
        setError(failure(failed, "Couldn't load the order"));
        return null;
      }
      setData({
        order: order.body as Order,
        bins: (move.body as { bins: Bin[] }).bins,
        dispatch: (dispatch.body as { dispatch: Dispatch }).dispatch,
      });
      setError("");
      setState("ready");
      return null;
    });
    return () => {
      active = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- version is the reload trigger.
  }, [id, version]);
  const patch = useCallback(
    (next: Partial<FieldData>) => setData((d) => (d ? { ...d, ...next } : d)),
    []
  );
  const reload = useCallback(() => setVersion((n) => n + 1), []);
  return { data, state, error, setError, patch, reload };
};
