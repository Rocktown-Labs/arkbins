// The signed-in customer's orders and their active move, loaded once and shared by the tab bar,
// the Move, Bins and Scan tabs, and the screens pushed over them. Signing out clears it.
import type { Bin, Move, Order } from "@arkbins/api-client";
import * as SecureStore from "expo-secure-store";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

import { api } from "@/lib/api";
import { failure, settle } from "@/lib/http";
import { activeOrder, activityFeed, unreadCount } from "@/lib/move";
import { useMe } from "@/lib/session";

const PAGE_SIZE = 50;
const SEEN_KEY = "arkbins_activity_seen";

interface MoveState {
  /** False until the first orders load finishes for this account. */
  ready: boolean;
  signedIn: boolean;
  name: string;
  orders: Order[] | undefined;
  order: Order | null;
  move: Move | null;
  error: string;
  refresh: () => Promise<void>;
  /** Replaces one bin after a save, so every screen shows it at once. */
  putBin: (bin: Bin) => void;
  setBins: (bins: Bin[]) => void;
  unread: number;
  markAllRead: () => void;
  seenAt: string | null;
}

const MoveContext = createContext<MoveState | null>(null);

const readSeen = async () => {
  try {
    return await SecureStore.getItemAsync(SEEN_KEY);
  } catch {
    return null;
  }
};

export const MoveProvider = ({ children }: { children: ReactNode }) => {
  const { session, me } = useMe();
  const userId = session.data?.user.id;
  const [orders, setOrders] = useState<Order[]>();
  const [move, setMove] = useState<Move | null>(null);
  const [error, setError] = useState("");
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const loadedFor = useRef<string | undefined>(undefined);

  const refresh = useCallback(async () => {
    if (!userId) {
      return;
    }
    // A reply that lands after a sign-out or account switch belongs to the old account.
    const stale = () => loadedFor.current !== userId;
    const reply = await settle(
      api.orders.$get({ query: { limit: String(PAGE_SIZE) } })
    );
    if (stale()) {
      return;
    }
    if (!(reply.ok && Array.isArray(reply.body))) {
      setError(failure(reply, "Could not load your orders."));
      return;
    }
    // Admins see every order on GET /orders; their own move is the one they booked.
    const mine = reply.body.filter((o) => o.userId === userId);
    setOrders(reply.body);
    setError("");
    const active = activeOrder(mine);
    if (!active) {
      setMove(null);
      return;
    }
    const moved = await settle(
      api.orders[":id"].move.$get({ param: { id: active.id } })
    );
    if (stale()) {
      return;
    }
    if (moved.ok && moved.body && "bins" in moved.body) {
      setMove(moved.body);
    } else {
      setError(failure(moved, "Could not load your move."));
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      loadedFor.current = undefined;
      // oxlint-disable-next-line react/set-state-in-effect -- clear the last account's move on sign-out.
      setOrders(undefined);
      setMove(null);
      setError("");
      return;
    }
    if (loadedFor.current === userId) {
      return;
    }
    loadedFor.current = userId;
    void refresh();
    void readSeen().then(setSeenAt);
  }, [userId, refresh]);

  const putBin = useCallback((bin: Bin) => {
    setMove((m) =>
      m ? { ...m, bins: m.bins.map((b) => (b.code === bin.code ? bin : b)) } : m
    );
  }, []);
  const setBins = useCallback((bins: Bin[]) => {
    setMove((m) => (m ? { ...m, bins } : m));
  }, []);
  const markAllRead = useCallback(() => {
    const at = new Date().toISOString();
    setSeenAt(at);
    void SecureStore.setItemAsync(SEEN_KEY, at).catch(() => null);
  }, []);

  const mine = useMemo(
    () => orders?.filter((o) => !userId || o.userId === userId) ?? [],
    [orders, userId]
  );
  const order = useMemo(() => activeOrder(mine), [mine]);
  const unread = useMemo(
    () => (move ? unreadCount(activityFeed(move), seenAt) : 0),
    [move, seenAt]
  );
  const value = useMemo<MoveState>(
    () => ({
      error,
      markAllRead,
      move: order && move?.order.id === order.id ? move : null,
      name: me?.name || session.data?.user.name || "",
      order,
      orders: orders ? mine : undefined,
      putBin,
      ready: !userId || orders !== undefined || Boolean(error),
      refresh,
      seenAt,
      setBins,
      signedIn: Boolean(userId),
      unread,
    }),
    [
      error,
      markAllRead,
      me?.name,
      mine,
      move,
      order,
      orders,
      putBin,
      refresh,
      seenAt,
      session.data?.user.name,
      setBins,
      unread,
      userId,
    ]
  );
  return <MoveContext value={value}>{children}</MoveContext>;
};

export const useMove = () => {
  const state = use(MoveContext);
  if (!state) {
    throw new Error("useMove needs a MoveProvider above it");
  }
  return state;
};
