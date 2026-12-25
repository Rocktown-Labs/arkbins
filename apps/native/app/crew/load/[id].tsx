// Pick & Load: scan each tote onto the order, confirm the dollies, then mark the truck
// loaded. Same rules as the website's Pick & Load screen and the server's dispatch checks.
// v2 look (spec 8.6): pine progress header with a coral line, a checklist grouped by piece
// type (yellow-lid totes, red donation bins, dollies) and a floating glass bar.
import type { Bin, Dispatch } from "@arkbins/api-client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import Animated from "react-native-reanimated";

import { GlassBar } from "@/components/nav/glass";
import { Scanner } from "@/components/scanner";
import {
  Button,
  Card,
  ErrorText,
  Field,
  Loading,
  Notice,
  ProgressLine,
  Toggle,
} from "@/components/ui";
import {
  CreamSheet,
  HeroHeader,
  PushedFallback,
  VibrantScroll,
} from "@/components/vibrant/hero";
import {
  EmptyState,
  Icon,
  Pill,
  SectionHead,
  ToteIcon,
} from "@/components/vibrant/kit";
import { PressScale, haptic, useMotion } from "@/components/vibrant/motion";
import { api } from "@/lib/api";
import { loadProgress, plural, scanSummary, stamp } from "@/lib/crew";
import type { AddResult } from "@/lib/crew";
import { useFieldOrder } from "@/lib/field-order";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import { kitName, parseBinCodes, shortRef, windowText } from "@/lib/shared";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

/** One scanned bin: Mono sticker code on sage with a coral check. */
const ScannedRow = ({
  bin,
  donation,
  onRemove,
  index,
}: {
  bin: Bin;
  donation: boolean;
  onRemove?: () => void;
  index: number;
}) => {
  const motion = useMotion();
  return (
    <Animated.View
      entering={motion.enterAt(index)}
      layout={motion.layout}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 52,
        paddingHorizontal: 14,
        borderRadius: RADIUS.chip,
        borderCurve: "continuous",
        backgroundColor: donation ? C.donationRedBg : C.sageBg,
        borderWidth: 1,
        borderColor: donation ? C.donationRedBorder : "#C9DDD3",
      }}
    >
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: C.coralText,
        }}
      >
        <Icon name="checkmark" size={13} color={C.white} weight="bold" />
      </View>
      <Text
        style={[TYPE.mono, { flex: 1, fontSize: 16, color: C.pine }]}
        accessibilityLabel={`${bin.code} scanned`}
      >
        {bin.code}
      </Text>
      {onRemove ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={`Remove ${bin.code}`}
          hitSlop={10}
          onPress={onRemove}
        >
          <Text
            style={{
              fontFamily: FONTS.bodyBold,
              fontSize: 13,
              color: C.donationRed,
            }}
          >
            Remove
          </Text>
        </PressScale>
      ) : null}
    </Animated.View>
  );
};

/** Dashed placeholder for pieces still waiting for a scan. */
const WaitingRow = ({ count, what }: { count: number; what: string }) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      minHeight: 52,
      paddingHorizontal: 14,
      borderRadius: RADIUS.chip,
      borderCurve: "continuous",
      borderWidth: 1.5,
      borderStyle: "dashed",
      borderColor: C.creamBorder,
      backgroundColor: C.white,
    }}
  >
    <View
      style={{
        width: 26,
        height: 26,
        borderRadius: 13,
        borderWidth: 1.5,
        borderColor: C.creamBorder,
      }}
    />
    <Text style={[TYPE.body, { flex: 1, color: C.inkSoft }]}>
      {count} more {what} to scan
    </Text>
  </View>
);

const GroupHeader = ({
  icon,
  label,
  done,
  total,
}: {
  icon: React.ReactNode;
  label: string;
  done: number;
  total: number;
}) => (
  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
    {icon}
    <Text style={[TYPE.cardTitle, { flex: 1 }]}>{label}</Text>
    <Text
      style={[
        TYPE.mono,
        { fontSize: 13, color: done >= total ? C.sage : C.coralText },
      ]}
    >
      {done} / {total}
    </Text>
  </View>
);

// oxlint-disable-next-line complexity -- one screen: header, checklist, scanner and the floating bar.
const PickLoadScreen = () => {
  const router = useRouter();
  const { id: orderId } = useLocalSearchParams<{ id: string }>();
  const field = useFieldOrder(orderId);
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState("");
  const [feedbackOk, setFeedbackOk] = useState(true);
  // Server errors carry their own wording, so the tone comes from the reply, not the text.
  const say = (text: string, ok: boolean) => {
    setFeedback(text);
    setFeedbackOk(ok);
  };
  const [busy, setBusy] = useState(false);
  const [dollies, setDollies] = useState(false);
  const [scanning, setScanning] = useState(false);

  if (field.state === "missing") {
    return (
      <PushedFallback>
        <EmptyState
          icon={<Icon name="questionmark.folder" size={30} color={C.coral} />}
          title="Order not found"
          body="It may have been cancelled. Head back to the board."
        />
      </PushedFallback>
    );
  }
  if (!field.data) {
    return field.error ? (
      <PushedFallback>
        <ErrorText>{field.error}</ErrorText>
        <Button label="Try again" onPress={() => field.reload()} />
      </PushedFallback>
    ) : (
      <PushedFallback>
        <Loading label="Loading the order…" />
      </PushedFallback>
    );
  }
  const { order, bins, dispatch } = field.data;
  const progress = loadProgress(order, bins);
  const loaded = Boolean(dispatch.loadedAt);
  const param = { param: { id: order.id } };
  const totalPieces = order.totes + order.donationTotes + order.dollies;
  const donePieces =
    Math.min(progress.totes, order.totes) +
    Math.min(progress.donation, order.donationTotes) +
    (dollies || loaded ? order.dollies : 0);
  const ready = progress.complete && dollies;
  // Only booked orders can be loaded; the server refuses changes to the rest.
  const open = order.status === "booked";
  const editable = open && !loaded;
  const totes = bins.filter((b) => b.kind === "tote");
  const donation = bins.filter((b) => b.kind !== "tote");

  const add = async (raw: string) => {
    const codes = parseBinCodes(raw);
    if (codes.length === 0) {
      haptic.error();
      say("That isn't an ArkBins sticker code.", false);
      return;
    }
    if (busy) {
      say(`Still saving the last scan. Scan ${codes.join(", ")} again.`, false);
      return;
    }
    setBusy(true);
    const result = await settle(
      api.orders[":id"].bins.$post({ ...param, json: { codes } })
    );
    setBusy(false);
    if (!result.ok) {
      haptic.error();
      say(failure(result, "Couldn't add those codes"), false);
      return;
    }
    const body = result.body as AddResult;
    if (body.added.length > 0) {
      haptic.success();
    } else {
      haptic.error();
    }
    setDraft("");
    say(scanSummary(body), body.added.length > 0);
    field.patch({ bins: body.bins });
  };
  const remove = async (code: string) => {
    setBusy(true);
    const result = await settle(
      api.orders[":id"].bins[":code"].$delete({ param: { id: order.id, code } })
    );
    setBusy(false);
    if (!result.ok) {
      say(failure(result, `Couldn't remove ${code}`), false);
      return;
    }
    say(`Removed ${code}.`, true);
    field.patch({ bins: bins.filter((b) => b.code !== code) });
  };
  const step = async (next: "loaded" | "unloaded") => {
    setBusy(true);
    const json =
      next === "loaded"
        ? { step: next, dolliesLoaded: dollies ? order.dollies : 0 }
        : { step: next };
    const result = await settle(
      api.admin.orders[":id"].dispatch.$post({ ...param, json })
    );
    setBusy(false);
    if (!result.ok) {
      haptic.error();
      say(failure(result, "Couldn't save the load"), false);
      return;
    }
    if (next === "loaded") {
      haptic.success();
    }
    say(next === "loaded" ? "Truck loaded." : "Load reopened.", true);
    field.patch({ dispatch: (result.body as { dispatch: Dispatch }).dispatch });
  };
  const goDrop = () =>
    router.replace({ pathname: "/crew/drop/[id]", params: { id: order.id } });

  return (
    <View style={{ flex: 1, backgroundColor: C.creamBg }}>
      <VibrantScroll clearance="pushedWithBar">
        <HeroHeader
          minHeight={270}
          eyebrow={`${shortRef(order.id)} · ${order.city}`}
          title={kitName(order.kit)}
        >
          <Text
            style={{
              fontFamily: FONTS.bodyMedium,
              fontSize: 13.5,
              color: "rgba(255,240,214,0.78)",
            }}
          >
            Delivery {windowText(order.deliveryWindow)}
          </Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "baseline",
              justifyContent: "space-between",
              marginTop: 10,
            }}
          >
            <Text
              style={[TYPE.mono, { fontSize: 15, color: C.cream }]}
              accessibilityLabel={`${donePieces} of ${totalPieces} pieces loaded`}
            >
              {donePieces} of {totalPieces} loaded
            </Text>
            {loaded ? <Pill label="Truck loaded" tone="sage" mono /> : null}
          </View>
          <ProgressLine done={donePieces} total={totalPieces} />
        </HeroHeader>
        <CreamSheet>
          {order.payment === "test" ? (
            <Notice tone="coral">
              TEST ORDER. Don’t load real stock for it.
            </Notice>
          ) : null}
          {scanning && editable ? (
            <Scanner
              onScan={(raw) => {
                void add(raw);
              }}
              onClose={() => setScanning(false)}
            />
          ) : null}
          {feedback ? (
            <Notice tone={feedbackOk ? "sage" : "coral"}>{feedback}</Notice>
          ) : null}

          {open ? null : (
            <Notice tone="cream">
              This order is {order.status.replace("_", " ")}. Nothing to load.
            </Notice>
          )}
          {loaded ? (
            <Card>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: C.coralText,
                    boxShadow: SHADOW.cta,
                  }}
                >
                  <Icon
                    name="checkmark"
                    size={20}
                    color={C.white}
                    weight="bold"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={TYPE.cardTitle}>Truck loaded</Text>
                  <Text
                    style={[TYPE.mono, { fontSize: 12.5, color: C.inkSoft }]}
                  >
                    {stamp(dispatch.loadedAt)}
                  </Text>
                </View>
              </View>
              {/* The server refuses to reopen once the driver is on the way. */}
              {open && !dispatch.enRouteAt ? (
                <Button
                  label="Reopen load"
                  tone="secondary"
                  compact
                  busy={busy}
                  onPress={() => {
                    void step("unloaded");
                  }}
                />
              ) : null}
            </Card>
          ) : null}

          <SectionHead title="Checklist" aside={`${bins.length} scanned`} />
          <Card>
            <GroupHeader
              icon={<ToteIcon size={26} lid={C.yellowLid} />}
              label="Totes"
              done={progress.totes}
              total={order.totes}
            />
            {totes.map((bin, i) => (
              <ScannedRow
                key={bin.code}
                bin={bin}
                donation={false}
                index={i}
                onRemove={
                  editable
                    ? () => {
                        void remove(bin.code);
                      }
                    : undefined
                }
              />
            ))}
            {progress.totes < order.totes ? (
              <WaitingRow
                count={order.totes - progress.totes}
                what={order.totes - progress.totes === 1 ? "tote" : "totes"}
              />
            ) : null}
          </Card>
          {order.donationTotes > 0 || donation.length > 0 ? (
            <Card>
              <GroupHeader
                icon={
                  <ToteIcon
                    size={26}
                    lid={C.donationRed}
                    body={C.donationRed}
                  />
                }
                label="Red donation bins"
                done={progress.donation}
                total={order.donationTotes}
              />
              {donation.map((bin, i) => (
                <ScannedRow
                  key={bin.code}
                  bin={bin}
                  donation
                  index={i}
                  onRemove={
                    editable
                      ? () => {
                          void remove(bin.code);
                        }
                      : undefined
                  }
                />
              ))}
              {progress.donation < order.donationTotes ? (
                <WaitingRow
                  count={order.donationTotes - progress.donation}
                  what="DON- bins"
                />
              ) : null}
            </Card>
          ) : null}
          <Card>
            <GroupHeader
              icon={<Icon name="cart.fill" size={22} color={C.pine} />}
              label="Dollies"
              done={dollies || loaded ? order.dollies : 0}
              total={order.dollies}
            />
            <View
              pointerEvents={editable ? "auto" : "none"}
              style={{ opacity: editable ? 1 : 0.6 }}
            >
              <Toggle
                label={`${plural(order.dollies, "dolly", "dollies")} on the truck`}
                value={dollies || loaded}
                onChange={setDollies}
              />
            </View>
          </Card>

          {editable ? (
            <Card tone="cream">
              <Field
                label="Or type codes"
                value={draft}
                autoCapitalize="characters"
                placeholder="BIN-042, BIN-043"
                onChangeText={setDraft}
                onSubmitEditing={() => {
                  void add(draft);
                }}
                style={[TYPE.mono, { fontSize: 16 }]}
              />
              <Button
                label="Add codes"
                tone="secondary"
                compact
                busy={busy}
                disabled={!draft.trim()}
                onPress={() => {
                  void add(draft);
                }}
              />
            </Card>
          ) : null}
        </CreamSheet>
      </VibrantScroll>
      <GlassBar>
        {open ? null : (
          <View style={{ flex: 1 }}>
            <Button
              label="Back to the board"
              tone="pine"
              onPress={() => router.back()}
            />
          </View>
        )}
        {open && loaded ? (
          <View style={{ flex: 1 }}>
            <Button
              label="Go to drop-off"
              tone="pine"
              icon={<Icon name="truck.box.fill" size={15} color={C.cream} />}
              onPress={goDrop}
            />
          </View>
        ) : null}
        {editable ? (
          <View style={{ flex: 1, flexDirection: "row", gap: 8 }}>
            {ready ? null : (
              <View style={{ flex: 1 }}>
                <Button
                  label="Scan next"
                  icon={
                    <Icon name="qrcode.viewfinder" size={15} color={C.white} />
                  }
                  onPress={() => setScanning(true)}
                />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Button
                label={ready ? "Mark truck loaded" : "Load truck"}
                testID="mark-loaded"
                tone="pine"
                busy={busy}
                disabled={!ready}
                onPress={() => {
                  void step("loaded");
                }}
              />
            </View>
          </View>
        ) : null}
      </GlassBar>
    </View>
  );
};

export default PickLoadScreen;
