// One order for staff: details, advance it (delivered, then picked up with returned counts),
// its charges (add a damage or missing-item charge, waive an open one) and its issues.
// Adding a charge emails the customer a pay link, so the form asks before it sends.
import type { Issue, Order } from "@arkbins/api-client";
import {
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Linking, ScrollView, Text, View } from "react-native";

import { PAGE_PAD, Timeline, WhiteCard } from "@/components/move/parts";
import {
  Button,
  Card,
  Chip,
  ErrorText,
  Field,
  Loading,
  Notice,
  Stepper,
} from "@/components/ui";
import { Icon, Pill, Segments } from "@/components/vibrant/kit";
import { haptic } from "@/components/vibrant/motion";
import { api } from "@/lib/api";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import { ago, issueLabel } from "@/lib/move";
import {
  adminStatus,
  formatCents,
  kitName,
  mapsHref,
  pieceSummary,
  shortRef,
  windowText,
} from "@/lib/shared";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C, TYPE } from "@/theme/tokens";

interface Charge {
  id: string;
  kind: "damage" | "missing" | "extension" | string;
  binCode: string | null;
  description: string;
  amountCents: number;
  /** Empty until the customer pays: tax is added at checkout. */
  totalCents: number | null;
  status: "open" | "paid" | "waived" | string;
  createdAt: string;
}

const KINDS = [
  { key: "damage", label: "Damage" },
  { key: "missing", label: "Missing item" },
] as const;

const DOLLARS = /^\d{1,4}(?:\.\d{1,2})?$/u;

const Line = ({ label, value }: { label: string; value: string }) => (
  <View
    style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}
  >
    <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 14, color: C.sage }}>
      {label}
    </Text>
    <Text
      style={{
        flexShrink: 1,
        textAlign: "right",
        fontFamily: FONTS.bodyBold,
        fontSize: 14,
        color: C.pine,
      }}
    >
      {value}
    </Text>
  </View>
);

const chargeTone = (status: string) => {
  if (status === "paid") {
    return "sage" as const;
  }
  if (status === "open") {
    return "coralSoft" as const;
  }
  return "neutral" as const;
};

type LateReason = "customer" | "arkbins";
const LATE_LABEL: Record<LateReason, string> = {
  customer: "Customer wasn't ready",
  arkbins: "ArkBins was late",
};

const OpsOrderScreen = () => {
  useStatusBarOnFocus("dark");
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [returned, setReturned] = useState({ totes: 0, dollies: 0 });
  const [kind, setKind] = useState<"damage" | "missing">("damage");
  const [binCode, setBinCode] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [adding, setAdding] = useState(false);
  const [lateDays, setLateDays] = useState(0);
  const [late, setLate] = useState<LateReason | null>(null);

  const load = useCallback(async () => {
    const [o, c, i] = await Promise.all([
      settle(api.orders[":id"].$get({ param: { id } })),
      settle(api.orders[":id"].charges.$get({ param: { id } })),
      settle(api.orders[":id"].issues.$get({ param: { id } })),
    ]);
    if (o.ok && o.body && "id" in o.body) {
      setOrder(o.body);
      setReturned({ totes: o.body.totes, dollies: o.body.dollies });
    } else {
      setError(failure(o, "Couldn't load this order."));
    }
    if (c.ok && Array.isArray(c.body)) {
      setCharges(c.body as Charge[]);
    }
    if (i.ok && Array.isArray(i.body)) {
      setIssues(i.body);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  if (!order) {
    return error ? (
      <View style={{ padding: PAGE_PAD }}>
        <ErrorText>{error}</ErrorText>
      </View>
    ) : (
      <Loading label="Loading order" />
    );
  }

  const advance = async () => {
    setBusy(true);
    setError("");
    const pickup = order.status === "delivered";
    const reply = await settle(
      api.orders[":id"].$patch({
        param: { id },
        json: pickup
          ? {
              action: "advance",
              expectedStatus: "delivered",
              returnedTotes: returned.totes,
              returnedDollies: returned.dollies,
              ...(late ? { lateReason: late } : {}),
            }
          : { action: "advance", expectedStatus: "booked" },
      })
    );
    setBusy(false);
    const body = reply.body as { code?: string; lateDays?: number } | null;
    if (reply.status === 409 && body?.code === "late_reason_required") {
      haptic.error();
      setLateDays(body.lateDays ?? 1);
      return;
    }
    if (!(reply.ok && reply.body && "id" in reply.body)) {
      haptic.error();
      setError(failure(reply, "Couldn't update this order."));
      return;
    }
    haptic.success();
    setOrder(reply.body);
    // A short pickup opens a shortfall issue on the server, so refresh the lists too.
    void load();
  };

  const cents = DOLLARS.test(amount.trim())
    ? Math.round(Number(amount.trim()) * 100)
    : 0;
  const chargeReady =
    cents >= 100 && cents <= 100_000 && description.trim().length > 0;

  const sendCharge = async () => {
    setBusy(true);
    setError("");
    const reply = await settle(
      api.admin.orders[":id"].charges.$post({
        param: { id },
        json: {
          kind,
          description: description.trim(),
          amountCents: cents,
          binCode: binCode.trim() ? binCode.trim().toUpperCase() : null,
        },
      })
    );
    setBusy(false);
    if (!(reply.ok && reply.body && "id" in reply.body)) {
      haptic.error();
      setError(failure(reply, "Couldn't add the charge."));
      return;
    }
    haptic.success();
    setAdding(false);
    setDescription("");
    setAmount("");
    setBinCode("");
    void load();
  };

  const confirmCharge = () => {
    Alert.alert(
      `Charge ${formatCents(cents)}?`,
      `${order.email} gets an email with a pay link (tax is added at checkout).`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Send charge",
          onPress: () => {
            void sendCharge();
          },
        },
      ]
    );
  };

  const waive = (charge: Charge) => {
    Alert.alert("Waive this charge?", "The pay link stops working.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Waive",
        style: "destructive",
        onPress: async () => {
          const reply = await settle(
            api.admin.charges[":id"].$patch({
              param: { id: charge.id },
              json: { action: "waive" },
            })
          );
          if (!reply.ok) {
            setError(failure(reply, "Couldn't waive the charge."));
            return;
          }
          void load();
        },
      },
    ]);
  };

  let advanceBlock = null;
  if (order.status === "booked") {
    advanceBlock = (
      <View style={{ gap: 8 }}>
        <Button
          label="Open drop-off"
          tone="soft"
          icon={<Icon name="camera.fill" size={14} color={C.pine} />}
          onPress={() =>
            router.push({ pathname: "/crew/drop/[id]", params: { id } })
          }
        />
        <Button
          label="Mark delivered"
          tone="pine"
          busy={busy}
          onPress={() => {
            void advance();
          }}
          testID="ops-mark-delivered"
        />
      </View>
    );
  } else if (order.status === "delivered") {
    advanceBlock = (
      <WhiteCard>
        <Text style={TYPE.cardTitle}>Pickup</Text>
        <Stepper
          label="Totes back"
          value={returned.totes}
          min={0}
          max={order.totes}
          onChange={(totes) => setReturned((r) => ({ ...r, totes }))}
        />
        <Stepper
          label="Dollies back"
          value={returned.dollies}
          min={0}
          max={order.dollies}
          onChange={(dollies) => setReturned((r) => ({ ...r, dollies }))}
        />
        {lateDays > 0 ? (
          <Card tone="cream">
            <Text style={[TYPE.body, { fontFamily: FONTS.bodyBold }]}>
              {`This pickup is ${lateDays} ${lateDays === 1 ? "day" : "days"} late`}
            </Text>
            <Text style={[TYPE.label, { color: C.inkSoft }]}>
              A late fee applies only when the customer wasn’t ready.
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {(Object.keys(LATE_LABEL) as LateReason[]).map((reason) => (
                <Chip
                  key={reason}
                  label={LATE_LABEL[reason]}
                  selected={late === reason}
                  onPress={() => setLate(reason)}
                />
              ))}
            </View>
          </Card>
        ) : null}
        <Button
          label="Mark picked up"
          tone="pine"
          busy={busy}
          disabled={lateDays > 0 && !late}
          onPress={() => {
            void advance();
          }}
          testID="ops-mark-picked-up"
        />
      </WhiteCard>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: `Order ${shortRef(order.id)}` }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        style={{ flex: 1, backgroundColor: C.creamBg }}
        contentContainerStyle={{
          padding: PAGE_PAD,
          gap: 14,
          paddingBottom: 80,
        }}
      >
        <WhiteCard>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text style={[TYPE.cardTitle, { flex: 1 }]}>
              {kitName(order.kit)}
            </Text>
            <Pill
              label={adminStatus(order.status).label}
              tone={order.status === "delivered" ? "pine" : "coralSoft"}
            />
          </View>
          <Timeline order={order} />
          <Line label="Customer" value={order.email} />
          <Line label="Pieces" value={pieceSummary(order)} />
          <Line label="Window" value={windowText(order.deliveryWindow)} />
          <Line
            label="Total"
            value={
              order.totalCents === null
                ? "Not paid"
                : formatCents(order.totalCents)
            }
          />
          <Button
            label="Open address in Maps"
            tone="soft"
            compact
            icon={<Icon name="map.fill" size={14} color={C.pine} />}
            onPress={() => {
              void Linking.openURL(mapsHref(order.deliveryAddress));
            }}
          />
          {order.payment === "test" ? (
            <Notice tone="cream">TEST ORDER. No money moved.</Notice>
          ) : null}
        </WhiteCard>

        <ErrorText>{error}</ErrorText>
        {advanceBlock}

        <Text style={[TYPE.cardTitle, { fontSize: 18, marginTop: 6 }]}>
          Charges
        </Text>
        {charges.length === 0 ? (
          <Text
            style={{
              fontFamily: FONTS.bodyMedium,
              fontSize: 13.5,
              color: C.sage,
            }}
          >
            No charges on this order.
          </Text>
        ) : (
          charges.map((charge) => (
            <WhiteCard key={charge.id}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
              >
                <Pill label={issueLabel(charge.kind)} tone="neutral" />
                {charge.binCode ? (
                  <Pill label={charge.binCode} tone="neutral" mono />
                ) : null}
                <Pill
                  label={issueLabel(charge.status)}
                  tone={chargeTone(charge.status)}
                />
                <Text
                  style={{
                    marginLeft: "auto",
                    fontFamily: FONTS.bodyBold,
                    fontSize: 15,
                    color: C.pine,
                  }}
                >
                  {formatCents(charge.totalCents ?? charge.amountCents)}
                </Text>
              </View>
              <Text style={[TYPE.body, { color: C.pine }]}>
                {charge.description}
              </Text>
              <Text
                style={{
                  fontFamily: FONTS.bodyMedium,
                  fontSize: 12,
                  color: C.sage,
                }}
              >
                {ago(charge.createdAt)}
              </Text>
              {charge.status === "open" ? (
                <Button
                  label="Waive"
                  tone="secondary"
                  compact
                  onPress={() => waive(charge)}
                />
              ) : null}
            </WhiteCard>
          ))
        )}
        {adding ? (
          <WhiteCard>
            <Segments
              options={KINDS}
              value={kind}
              onChange={setKind}
              label="Charge type"
            />
            <Field
              label="Bin (optional)"
              value={binCode}
              onChangeText={setBinCode}
              placeholder="BIN-012"
              autoCapitalize="characters"
              autoCorrect={false}
            />
            <Field
              label="What happened"
              value={description}
              onChangeText={setDescription}
              placeholder="Cracked lid on return"
              maxLength={500}
              multiline
            />
            <Field
              label="Amount (USD)"
              value={amount}
              onChangeText={setAmount}
              placeholder="25.00"
              keyboardType="decimal-pad"
              testID="ops-charge-amount"
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button
                  label="Cancel"
                  tone="secondary"
                  compact
                  onPress={() => setAdding(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label="Review charge"
                  tone="danger"
                  compact
                  disabled={!chargeReady}
                  busy={busy}
                  onPress={confirmCharge}
                  testID="ops-charge-send"
                />
              </View>
            </View>
          </WhiteCard>
        ) : (
          <Button
            label="Add a damage or missing charge"
            tone="soft"
            onPress={() => setAdding(true)}
            testID="ops-add-charge"
          />
        )}

        <Text style={[TYPE.cardTitle, { fontSize: 18, marginTop: 6 }]}>
          Issues
        </Text>
        {issues.length === 0 ? (
          <Text
            style={{
              fontFamily: FONTS.bodyMedium,
              fontSize: 13.5,
              color: C.sage,
            }}
          >
            No issues reported.
          </Text>
        ) : (
          issues.map((issue) => (
            <WhiteCard key={issue.id}>
              <View
                style={{ flexDirection: "row", gap: 8, alignItems: "center" }}
              >
                <Pill label={issueLabel(issue.category)} tone="coralSoft" />
                <Pill
                  label={issueLabel(issue.status)}
                  tone={issue.status === "open" ? "coralSoft" : "sage"}
                />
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
              <Text style={[TYPE.body, { color: C.pine }]}>
                {issue.description}
              </Text>
              {issue.resolution ? (
                <Text
                  style={{
                    fontFamily: FONTS.bodyMedium,
                    fontSize: 13,
                    color: C.sage,
                  }}
                >
                  Resolved: {issue.resolution}
                </Text>
              ) : null}
            </WhiteCard>
          ))
        )}
      </ScrollView>
    </>
  );
};

export default OpsOrderScreen;
