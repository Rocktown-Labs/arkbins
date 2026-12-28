// Pickup scans for big orders. The crew sweeps the camera across the stack and every sticker
// counts the moment it's read; the codes go to the server in small batches, so 80 totes don't
// mean 80 waits. A failed batch stays queued and goes again with the next scan or on retry.
import type { PickupState } from "@arkbins/api-client";
import { useCallback, useEffect, useRef, useState } from "react";

import { haptic } from "@/components/vibrant/motion";
import { api } from "@/lib/api";
import { sortScan } from "@/lib/crew";
import { failure, settle } from "@/lib/http";

const BATCH_MS = 600;

export const usePickupScans = (
  orderId: string,
  pickup: PickupState | undefined,
  setPickup: (next: PickupState) => void
) => {
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [strays, setStrays] = useState<string[]>([]);
  const [last, setLast] = useState("");
  const [note, setNote] = useState("");
  const [saveError, setSaveError] = useState("");
  const sending = useRef(false);
  const pendingRef = useRef(pending);
  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  const flush = useCallback(async () => {
    const codes = [...pendingRef.current];
    if (sending.current || codes.length === 0) {
      return;
    }
    sending.current = true;
    const reply = await settle(
      api.admin.orders[":id"].pickup.scan.$post({
        param: { id: orderId },
        json: { codes },
      })
    );
    sending.current = false;
    if (!(reply.ok && reply.body && "pickup" in reply.body)) {
      setSaveError(failure(reply, `Couldn't save ${codes.length} scans yet.`));
      return;
    }
    setSaveError("");
    setPickup(reply.body.pickup);
    setPending((now) => new Set([...now].filter((c) => !codes.includes(c))));
  }, [orderId, setPickup]);

  // Each new scan restarts a short timer, then everything queued goes in one request.
  useEffect(() => {
    if (pending.size === 0) {
      return;
    }
    const timer = setTimeout(() => {
      void flush();
    }, BATCH_MS);
    return () => clearTimeout(timer);
  }, [pending, flush]);

  const scan = (raw: string) => {
    if (!pickup) {
      return;
    }
    const onOrder = new Set(pickup.bins.map((b) => b.code));
    const seen = new Set([
      ...pickup.bins.filter((b) => b.pickedUpAt).map((b) => b.code),
      ...pending,
      ...strays,
    ]);
    const result = sortScan(raw, onOrder, seen);
    if (!result.valid) {
      haptic.error();
      setNote("That isn't an ArkBins sticker code.");
      return;
    }
    if (result.stray.length > 0) {
      haptic.error();
      setStrays((now) => [...now, ...result.stray]);
    }
    if (result.fresh.length > 0) {
      haptic.success();
      setPending((now) => new Set([...now, ...result.fresh]));
      setLast(result.fresh.at(-1) ?? "");
    }
    setNote("");
  };

  return {
    pending,
    strays,
    last,
    note,
    saveError,
    scan,
    retry: () => {
      void flush();
    },
  };
};
