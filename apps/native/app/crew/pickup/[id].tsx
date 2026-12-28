// Pickup: scan every tote before leaving the customer's, count the dollies, then slide to
// finish. Built for big stacks (80+ totes): one big count, a camera that stays open while the
// crew sweeps the stack, and only the totes still out, sorted. Only scanned totes count as
// returned, so a short stack opens a shortfall on the server. A late pickup asks who caused it.
import type { Order, PickupState } from "@arkbins/api-client";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Text, View } from "react-native";

import { ToteSheet } from "@/components/crew/tote-sheet";
import { GlassBar } from "@/components/nav/glass";
import { Scanner } from "@/components/scanner";
import {
  Button,
  Card,
  Chip,
  ErrorText,
  Field,
  Loading,
  Notice,
  ProgressLine,
  Stepper,
  Toggle,
} from "@/components/ui";
import {
  CreamSheet,
  HeroHeader,
  PHOTOS,
  PushedFallback,
  VibrantScroll,
} from "@/components/vibrant/hero";
import { EmptyState, Icon, SectionHead } from "@/components/vibrant/kit";
import { haptic } from "@/components/vibrant/motion";
import { SlideToConfirm } from "@/components/vibrant/slide";
import { api } from "@/lib/api";
import {
  missingText,
  pickupBoard,
  pickupGap,
  plural,
  toteTiles,
} from "@/lib/crew";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import { usePickupScans } from "@/lib/pickup-scans";
import { mapsHref, shortRef } from "@/lib/shared";
import { C, RADIUS, TYPE } from "@/theme/tokens";

type LateReason = "customer" | "arkbins";

const LATE_LABEL: Record<LateReason, string> = {
  customer: "Customer wasn't ready",
  arkbins: "ArkBins was late",
};

// A few sticker codes to read off the stack; "View all" opens the full sheet.
const LEFT_PREVIEW = 12;

const CodeChip = ({ code }: { code: string }) => (
  <View
    testID={`pickup-left-${code}`}
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: RADIUS.chip,
      backgroundColor: C.creamBg,
      borderWidth: 1,
      borderColor: C.creamBorder,
    }}
  >
    <View
      style={{
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: code.startsWith("DON") ? C.donationRed : C.yellowLid,
      }}
    />
    <Text style={[TYPE.mono, { fontSize: 13 }]}>{code}</Text>
  </View>
);

// oxlint-disable-next-line complexity -- one phone screen walks scan, dollies, shortfall and finish.
const PickupScreen = () => {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [order, setOrder] = useState<Order>();
  const [pickup, setPickup] = useState<PickupState>();
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [dollies, setDollies] = useState<number | null>(null);
  const [shortOk, setShortOk] = useState(false);
  const [lateDays, setLateDays] = useState(0);
  const [late, setLate] = useState<LateReason | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const param = { param: { id } };
    const [o, p] = await Promise.all([
      settle(api.orders[":id"].$get(param)),
      settle(api.admin.orders[":id"].pickup.$get(param)),
    ]);
    if (o.status === 404) {
      setMissing(true);
      return;
    }
    if (!(o.ok && o.body)) {
      setError(failure(o, "Couldn't load the order"));
      return;
    }
    setOrder(o.body as Order);
    if (p.ok && p.body && "pickup" in p.body) {
      setPickup(p.body.pickup);
    }
    setError("");
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );
  const scans = usePickupScans(id, pickup, setPickup);

  if (missing) {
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
  if (!(order && pickup)) {
    return (
      <PushedFallback>
        {error ? (
          <>
            <ErrorText>{error}</ErrorText>
            <Button
              label="Try again"
              onPress={() => {
                void load();
              }}
            />
          </>
        ) : (
          <Loading label="Loading the pickup…" />
        )}
      </PushedFallback>
    );
  }

  if (order.status !== "delivered") {
    const done = order.status === "picked_up";
    return (
      <PushedFallback>
        <EmptyState
          icon={
            <Icon
              name={done ? "checkmark.circle.fill" : "archivebox.fill"}
              size={30}
              color={done ? C.sage : C.coral}
            />
          }
          title={done ? "Picked up" : "Nothing to pick up"}
          body={
            done
              ? `${plural(order.returnedTotes ?? pickup.scannedTotes, "tote", "totes")} back for ${shortRef(order.id)}. They go to the wash bay next.`
              : `${shortRef(order.id)} is ${order.status.replace("_", " ")}.`
          }
          action={
            <Button
              label="Back to the board"
              tone="pine"
              onPress={() => router.back()}
            />
          }
        />
      </PushedFallback>
    );
  }

  const board = pickupBoard(pickup.bins, scans.pending);
  const gap = pickupGap({
    totes: pickup.totes,
    donationTotes: pickup.donationTotes,
    scannedTotes: board.totes.back,
    scannedDonation: board.donation.back,
  });
  const returnedDollies = dollies ?? order.dollies;
  const saved = scans.pending.size === 0;
  const canFinish =
    (board.back > 0 || shortOk) &&
    saved &&
    (gap.complete || shortOk) &&
    (lateDays === 0 || late);
  const shownLeft = board.left.slice(0, LEFT_PREVIEW);
  const lock = (() => {
    if (board.back === 0 && !shortOk) {
      return "Scan totes to unlock";
    }
    if (!saved) {
      return "Saving scans…";
    }
    if (!(gap.complete || shortOk)) {
      return "Scan the rest to unlock";
    }
    return "Pick who caused the delay";
  })();

  const finish = async () => {
    setBusy(true);
    setError("");
    const reply = await settle(
      api.orders[":id"].$patch({
        param: { id },
        json: {
          action: "advance",
          expectedStatus: "delivered",
          returnedTotes: pickup.scannedTotes,
          returnedDollies,
          ...(late ? { lateReason: late } : {}),
        },
      })
    );
    setBusy(false);
    const body = reply.body as {
      code?: string;
      lateDays?: number;
    } | null;
    if (reply.status === 409 && body?.code === "late_reason_required") {
      haptic.error();
      setLateDays(body.lateDays ?? 1);
      return;
    }
    if (!(reply.ok && reply.body && "id" in reply.body)) {
      haptic.error();
      setError(failure(reply, "Couldn't finish the pickup"));
      return;
    }
    setOrder(reply.body as Order);
  };

  const hint = (() => {
    if (board.back === 0 && !shortOk) {
      return "Scan every tote, or confirm they're missing.";
    }
    if (!saved) {
      return "Saving scans…";
    }
    if (!(gap.complete || shortOk)) {
      return `Scan ${missingText(gap)}, or confirm they're missing.`;
    }
    if (lateDays > 0 && !late) {
      return "Say who caused the late pickup.";
    }
    return "Ready to finish.";
  })();

  return (
    <View style={{ flex: 1, backgroundColor: C.creamBg }}>
      <VibrantScroll clearance="pushedWithBar">
        <HeroHeader
          photo={PHOTOS.crates}
          minHeight={300}
          eyebrow={`${shortRef(order.id)} · return ${order.endDate}`}
          title="Pick up at"
          highlight={`${order.city}.`}
        >
          <View style={{ gap: 10, marginTop: 6 }}>
            <Text
              style={{
                fontFamily: FONTS.bodyBold,
                fontSize: 15,
                color: C.cream,
              }}
            >
              {order.deliveryAddress}
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button
                compact
                label="Maps"
                icon={<Icon name="map.fill" size={13} color={C.white} />}
                onPress={() => {
                  void Linking.openURL(mapsHref(order.deliveryAddress));
                }}
              />
            </View>
          </View>
        </HeroHeader>
        <CreamSheet>
          {order.payment === "test" ? (
            <Notice tone="coral">TEST ORDER.</Notice>
          ) : null}
          <Card>
            <View
              testID="pickup-count"
              accessible
              accessibilityLabel={`${board.back} of ${board.total} totes scanned`}
              style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}
            >
              <Text
                style={[
                  TYPE.hero,
                  { color: C.pine, fontSize: 56, lineHeight: 66 },
                ]}
              >
                {board.back}
              </Text>
              <Text
                style={[
                  TYPE.cardTitle,
                  { color: C.inkSoft, marginBottom: 10, flex: 1 },
                ]}
              >
                {`of ${board.total} scanned`}
              </Text>
            </View>
            <ProgressLine
              done={board.back}
              total={board.total}
              track={C.creamBorder}
            />
            <Text style={[TYPE.label, { color: C.inkSoft }]}>
              {[
                `Totes ${board.totes.back} of ${board.totes.total}`,
                board.donation.total > 0 &&
                  `Red donation ${board.donation.back} of ${board.donation.total}`,
              ]
                .filter(Boolean)
                .join("  ·  ")}
            </Text>
            {scanning ? (
              <>
                <Scanner
                  onScan={(raw) => scans.scan(raw)}
                  onClose={() => setScanning(false)}
                />
                <Text style={[TYPE.label, { textAlign: "center" }]}>
                  {scans.last
                    ? `${scans.last} counted. Keep sweeping the stack.`
                    : "Sweep the camera across the stack. Each sticker counts once."}
                </Text>
              </>
            ) : (
              <Button
                label={
                  board.back > 0
                    ? "Keep scanning"
                    : `Start scanning ${board.total} totes`
                }
                testID="pickup-camera"
                icon={
                  <Icon name="qrcode.viewfinder" size={15} color={C.white} />
                }
                onPress={() => setScanning(true)}
              />
            )}
            {scans.note ? <ErrorText>{scans.note}</ErrorText> : null}
            {scans.saveError ? (
              <View style={{ gap: 6 }}>
                <ErrorText>{scans.saveError}</ErrorText>
                <Button
                  label="Try saving again"
                  tone="soft"
                  compact
                  onPress={() => scans.retry()}
                />
              </View>
            ) : null}
            {typing ? (
              <>
                <Field
                  label="Type codes"
                  testID="pickup-code"
                  value={draft}
                  autoCapitalize="characters"
                  placeholder="BIN-042, BIN-043"
                  onChangeText={setDraft}
                  onSubmitEditing={() => {
                    if (!draft.trim()) {
                      return;
                    }
                    scans.scan(draft);
                    setDraft("");
                  }}
                  style={[TYPE.mono, { fontSize: 16 }]}
                />
                <Button
                  label="Check codes"
                  testID="pickup-check"
                  tone="soft"
                  compact
                  disabled={!draft.trim()}
                  onPress={() => {
                    scans.scan(draft);
                    setDraft("");
                  }}
                />
              </>
            ) : (
              <Button
                label="Sticker won't scan? Type it"
                testID="pickup-type"
                tone="secondary"
                compact
                onPress={() => setTyping(true)}
              />
            )}
          </Card>

          {scans.strays.length > 0 ? (
            <Card tone="cream">
              <Text style={[TYPE.body, { fontFamily: FONTS.bodyBold }]}>
                {`Not on this order: ${scans.strays.join(", ")}`}
              </Text>
              <Text style={[TYPE.label, { color: C.inkSoft }]}>
                Leave it with the customer, or log it at HQ.
              </Text>
            </Card>
          ) : null}

          <SectionHead
            title={board.left.length > 0 ? "Still out" : "All back"}
            aside={
              board.left.length > 0 ? String(board.left.length) : undefined
            }
          />
          <Card>
            {board.left.length > 0 ? (
              <>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
                >
                  {shownLeft.map((code) => (
                    <CodeChip key={code} code={code} />
                  ))}
                </View>
                {board.left.length > LEFT_PREVIEW ? (
                  <Text style={[TYPE.label, { color: C.inkSoft }]}>
                    {`+ ${board.left.length - LEFT_PREVIEW} more`}
                  </Text>
                ) : null}
              </>
            ) : (
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
              >
                <Icon name="checkmark.circle.fill" size={18} color={C.sage} />
                <Text
                  style={[TYPE.body, { flex: 1, fontFamily: FONTS.bodyBold }]}
                >
                  {`Every tote is scanned. ${plural(board.total, "tote", "totes")} back.`}
                </Text>
              </View>
            )}
            <Button
              label={`View all ${board.total} totes`}
              testID="pickup-view-all"
              tone="secondary"
              compact
              icon={
                <Icon name="square.grid.2x2.fill" size={13} color={C.pine} />
              }
              onPress={() => setSheet(true)}
            />
          </Card>

          <SectionHead title="Dollies" />
          <Card>
            <Stepper
              label="Dollies back"
              detail={`${plural(order.dollies, "dolly", "dollies")} went out`}
              value={returnedDollies}
              min={0}
              max={order.dollies}
              onChange={setDollies}
            />
          </Card>

          {gap.complete || scanning ? null : (
            <Card tone="cream">
              <Text style={[TYPE.body, { fontFamily: FONTS.bodyBold }]}>
                {`${missingText(gap)} not scanned`}
              </Text>
              <Text style={[TYPE.label, { color: C.inkSoft }]}>
                Anything you don’t scan counts as missing and opens a shortfall
                for the office to follow up.
              </Text>
              <Toggle
                label="They're missing, finish anyway"
                value={shortOk}
                onChange={setShortOk}
              />
            </Card>
          )}

          {lateDays > 0 ? (
            <Card tone="cream">
              <Text style={[TYPE.body, { fontFamily: FONTS.bodyBold }]}>
                {`This pickup is ${plural(lateDays, "day", "days")} late`}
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

          {canFinish ? null : (
            <Text style={[TYPE.label, { textAlign: "center" }]}>{hint}</Text>
          )}
        </CreamSheet>
      </VibrantScroll>
      <GlassBar>
        <View style={{ flex: 1, gap: 8 }}>
          <ErrorText>{error}</ErrorText>
          <SlideToConfirm
            label={canFinish ? "Slide to finish pickup" : lock}
            icon={canFinish ? undefined : "lock.fill"}
            testID="finish-pickup"
            busy={busy}
            disabled={!canFinish}
            onConfirm={() => {
              void finish();
            }}
          />
        </View>
      </GlassBar>
      <ToteSheet
        open={sheet}
        tiles={toteTiles(pickup.bins, scans.pending)}
        onClose={() => setSheet(false)}
        onScan={() => {
          setSheet(false);
          setScanning(true);
        }}
      />
    </View>
  );
};

export default PickupScreen;
