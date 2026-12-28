// Ops tab, staff only (an admin grant on the server): every order by status, the open issue
// queue with resolve, and customer reviews. An order opens its admin page (charges, advance).
import type { Issue, Order } from "@arkbins/api-client";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, Text, View } from "react-native";

import { MovePage, PageHeader, WhiteCard } from "@/components/move/parts";
import { Button, ErrorText, Field, Loading } from "@/components/ui";
import { EmptyState, Icon, Pill, Segments } from "@/components/vibrant/kit";
import { PressScale, haptic } from "@/components/vibrant/motion";
import { api } from "@/lib/api";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import { ago, issueLabel } from "@/lib/move";
import { useMe } from "@/lib/session";
import { adminStatus, formatOrderDate, kitName, shortRef } from "@/lib/shared";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C, TYPE } from "@/theme/tokens";

type View3 = "orders" | "issues" | "reviews";
type AdminIssue = Issue & {
  orderEmail: string;
  orderStartDate: string;
  orderStatus: Order["status"];
};
interface Review {
  orderId: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
  email: string;
}

const VIEWS: readonly { key: View3; label: string }[] = [
  { key: "orders", label: "Orders" },
  { key: "issues", label: "Issues" },
  { key: "reviews", label: "Reviews" },
];

const ORDER_GROUPS: readonly { status: Order["status"]; title: string }[] = [
  { status: "booked", title: "Booked" },
  { status: "delivered", title: "Out with customers" },
  { status: "picked_up", title: "Picked up" },
  { status: "cancelled", title: "Cancelled" },
];

const STATUS_TONE: Record<
  Order["status"],
  "coralSoft" | "pine" | "sage" | "neutral"
> = {
  booked: "coralSoft",
  delivered: "pine",
  picked_up: "sage",
  cancelled: "neutral",
};

const OrderRow = ({
  order,
  onPress,
}: {
  order: Order;
  onPress: () => void;
}) => (
  <PressScale
    feedback="select"
    onPress={onPress}
    accessibilityLabel={`Order ${shortRef(order.id)}, ${order.email}`}
  >
    <WhiteCard
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          numberOfLines={1}
          style={{ fontFamily: FONTS.bodyBold, fontSize: 14.5, color: C.pine }}
        >
          {order.email}
        </Text>
        <Text
          style={{
            fontFamily: FONTS.bodyMedium,
            fontSize: 12.5,
            color: C.sage,
          }}
        >
          {shortRef(order.id)} · {kitName(order.kit)} ·{" "}
          {formatOrderDate(order.startDate)} → {formatOrderDate(order.endDate)}
        </Text>
      </View>
      <Pill
        label={adminStatus(order.status).label}
        tone={STATUS_TONE[order.status]}
      />
      <Icon name="chevron.right" size={12} color={C.sage} />
    </WhiteCard>
  </PressScale>
);

const IssueCard = ({
  issue,
  onResolved,
}: {
  issue: AdminIssue;
  onResolved: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resolve = async () => {
    setBusy(true);
    const reply = await settle(
      api.issues[":id"].$patch({
        param: { id: issue.id },
        json: { action: "resolve", resolution: note.trim() },
      })
    );
    setBusy(false);
    if (!reply.ok) {
      haptic.error();
      setError(failure(reply, "Couldn't resolve this issue."));
      return;
    }
    haptic.success();
    onResolved();
  };
  return (
    <WhiteCard>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Pill label={issueLabel(issue.category)} tone="coralSoft" />
        {issue.binCode ? (
          <Pill label={issue.binCode} tone="neutral" mono />
        ) : null}
        <Text
          style={{
            marginLeft: "auto",
            fontFamily: FONTS.bodyMedium,
            fontSize: 12,
            color: C.sage,
          }}
        >
          {ago(issue.createdAt)}
        </Text>
      </View>
      <Text style={[TYPE.body, { color: C.pine }]}>{issue.description}</Text>
      <Text
        style={{ fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: C.sage }}
      >
        {issue.orderEmail} · {shortRef(issue.orderId)} ·{" "}
        {adminStatus(issue.orderStatus).label}
      </Text>
      {open ? (
        <>
          <Field
            label="What was done"
            value={note}
            onChangeText={setNote}
            placeholder="Swapped the tote on pickup"
          />
          <ErrorText>{error}</ErrorText>
          <Button
            label="Resolve"
            tone="pine"
            compact
            busy={busy}
            disabled={note.trim().length < 3}
            onPress={() => {
              void resolve();
            }}
          />
        </>
      ) : (
        <Button
          label="Resolve"
          tone="soft"
          compact
          onPress={() => setOpen(true)}
        />
      )}
    </WhiteCard>
  );
};

const OpsScreen = () => {
  useStatusBarOnFocus("dark");
  const router = useRouter();
  const { isCrew } = useMe();
  const [view, setView] = useState<View3>("orders");
  const [orders, setOrders] = useState<Order[]>();
  const [issues, setIssues] = useState<AdminIssue[]>();
  const [reviews, setReviews] = useState<Review[]>();
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [o, i, r] = await Promise.all([
      settle(api.orders.$get({ query: { limit: "100" } })),
      settle(api.issues.$get({ query: { status: "open", limit: "100" } })),
      settle(api.admin.reviews.$get()),
    ]);
    if (o.ok && Array.isArray(o.body)) {
      setOrders(o.body);
    }
    if (i.ok && Array.isArray(i.body)) {
      setIssues(i.body as AdminIssue[]);
    }
    if (r.ok && Array.isArray(r.body)) {
      setReviews(r.body as Review[]);
    }
    const bad = [o, i, r].find((x) => !x.ok);
    setError(bad ? failure(bad, "Couldn't load the ops queue.") : "");
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (isCrew) {
        void load();
      }
    }, [isCrew, load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  let body = <Loading label="Loading" />;
  if (view === "orders" && orders) {
    body = (
      <>
        {ORDER_GROUPS.map((g) => {
          const list = orders.filter((o) => o.status === g.status);
          if (list.length === 0) {
            return null;
          }
          return (
            <View key={g.status} style={{ gap: 8 }}>
              <Text style={[TYPE.cardTitle, { fontSize: 17 }]}>
                {g.title} · {list.length}
              </Text>
              {list.map((order) => (
                <OrderRow
                  key={order.id}
                  order={order}
                  onPress={() =>
                    router.push({
                      pathname: "/ops/order/[id]",
                      params: { id: order.id },
                    })
                  }
                />
              ))}
            </View>
          );
        })}
      </>
    );
  } else if (view === "issues" && issues) {
    body =
      issues.length === 0 ? (
        <EmptyState
          icon={<Icon name="checkmark.seal.fill" size={28} color={C.sage} />}
          title="No open issues"
          body="Customer and crew reports land here."
        />
      ) : (
        <>
          {issues.map((issue) => (
            <IssueCard
              key={issue.id}
              issue={issue}
              onResolved={() =>
                setIssues((l) => l?.filter((x) => x.id !== issue.id))
              }
            />
          ))}
        </>
      );
  } else if (view === "reviews" && reviews) {
    body =
      reviews.length === 0 ? (
        <EmptyState
          icon={<Icon name="star" size={28} color={C.sage} />}
          title="No reviews yet"
          body="Reviews arrive a few days after a return."
        />
      ) : (
        <>
          {reviews.map((r) => (
            <WhiteCard key={r.orderId}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
              >
                <Text
                  accessibilityLabel={`${r.rating} of 5 stars`}
                  style={{
                    fontFamily: FONTS.bodyHeavy,
                    fontSize: 15,
                    color: C.coralText,
                  }}
                >
                  {"★".repeat(r.rating)}
                  <Text style={{ color: C.creamBorder }}>
                    {"★".repeat(5 - r.rating)}
                  </Text>
                </Text>
                <Text
                  style={{
                    marginLeft: "auto",
                    fontFamily: FONTS.bodyMedium,
                    fontSize: 12,
                    color: C.sage,
                  }}
                >
                  {ago(r.updatedAt)}
                </Text>
              </View>
              {r.comment ? (
                <Text style={[TYPE.body, { color: C.pine }]}>{r.comment}</Text>
              ) : null}
              <Text
                style={{
                  fontFamily: FONTS.bodyMedium,
                  fontSize: 12.5,
                  color: C.sage,
                }}
              >
                {r.email} · {shortRef(r.orderId)}
              </Text>
            </WhiteCard>
          ))}
        </>
      );
  }

  const openIssues = issues?.length ?? 0;
  return (
    <MovePage
      header={<PageHeader title="Ops" />}
      refresh={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void onRefresh();
          }}
          tintColor={C.pine}
        />
      }
    >
      <Segments
        options={VIEWS.map((v) =>
          v.key === "issues" && openIssues
            ? { ...v, label: `Issues · ${openIssues}` }
            : v
        )}
        value={view}
        onChange={setView}
        label="Ops view"
      />
      <ErrorText>{error}</ErrorText>
      <View style={{ gap: 12 }}>{body}</View>
    </MovePage>
  );
};

export default OpsScreen;
