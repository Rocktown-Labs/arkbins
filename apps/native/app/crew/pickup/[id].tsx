// Pickup: scan every tote back off the customer's stack, count the dollies, then slide to
// finish. Only scanned totes count as returned, so a short stack opens a shortfall issue on
// the server. A pickup past the return date asks who caused the delay (late fee rules).
import type { Order, PickupState } from "@arkbins/api-client";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Text, View } from "react-native";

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
import { EmptyState, Icon, Pill, SectionHead } from "@/components/vibrant/kit";
import { haptic } from "@/components/vibrant/motion";
import { SlideToConfirm } from "@/components/vibrant/slide";
import { api } from "@/lib/api";
import { missingText, pickupGap, plural } from "@/lib/crew";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import { mapsHref, parseBinCodes, shortRef } from "@/lib/shared";
import { C, TYPE } from "@/theme/tokens";

type LateReason = "customer" | "arkbins";

const LATE_LABEL: Record<LateReason, string> = {
  customer: "Customer wasn't ready",
  arkbins: "ArkBins was late",
};

// oxlint-disable-next-line complexity -- one phone screen walks scan, dollies, shortfall and finish.
const PickupScreen = () => {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [order, setOrder] = useState<Order>();
  const [pickup, setPickup] = useState<PickupState>();
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [scanNote, setScanNote] = useState("");
  const [draft, setDraft] = useState("");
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

  const gap = pickupGap(pickup);
  const returnedDollies = dollies ?? order.dollies;
  const scannedAll = pickup.scannedTotes + pickup.scannedDonation;
  const expected = pickup.totes + pickup.donationTotes;
  const canFinish =
    scannedAll > 0 && (gap.complete || shortOk) && (lateDays === 0 || late);

  const scan = async (raw: string) => {
    const codes = parseBinCodes(raw);
    if (codes.length === 0) {
      haptic.error();
      setScanNote("That isn't an ArkBins sticker code.");
      return;
    }
    setBusy(true);
    const reply = await settle(
      api.admin.orders[":id"].pickup.scan.$post({
        param: { id },
        json: { codes },
      })
    );
    setBusy(false);
    if (!(reply.ok && reply.body && "pickup" in reply.body)) {
      haptic.error();
      setScanNote(failure(reply, "Couldn't save that scan."));
      return;
    }
    const { stray } = reply.body;
    setPickup(reply.body.pickup);
    setDraft("");
    if (stray.length > 0) {
      haptic.error();
      setScanNote(
        `${stray.join(", ")} isn't on this order. Leave it with the customer or log it at HQ.`
      );
      return;
    }
    haptic.success();
    setScanNote("");
  };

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
    if (scannedAll === 0) {
      return "Scan the first tote to start.";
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
          <SectionHead
            title="Scan each tote"
            aside={`${scannedAll} / ${expected}`}
          />
          <Card>
            <ProgressLine
              done={Math.min(scannedAll, expected)}
              total={expected}
              track={C.creamBorder}
            />
            {scanning ? (
              <Scanner
                onScan={(code) => {
                  void scan(code);
                }}
                onClose={() => setScanning(false)}
              />
            ) : (
              <Button
                label="Scan with camera"
                testID="pickup-camera"
                tone="secondary"
                compact
                icon={
                  <Icon name="qrcode.viewfinder" size={14} color={C.pine} />
                }
                onPress={() => setScanning(true)}
              />
            )}
            <Field
              label="Or type codes"
              testID="pickup-code"
              value={draft}
              autoCapitalize="characters"
              placeholder="BIN-042, BIN-043"
              error={scanNote}
              onChangeText={(text) => {
                setDraft(text);
                setScanNote("");
              }}
              onSubmitEditing={() => {
                void scan(draft);
              }}
              style={[TYPE.mono, { fontSize: 16 }]}
            />
            <Button
              label="Check codes"
              testID="pickup-check"
              tone="soft"
              compact
              busy={busy}
              disabled={!draft.trim()}
              onPress={() => {
                void scan(draft);
              }}
            />
            <View style={{ gap: 8 }}>
              {pickup.bins.map((bin) => {
                const back = Boolean(bin.pickedUpAt);
                const lid =
                  bin.kind === "donation" ? C.donationRed : C.yellowLid;
                return (
                  <View
                    key={bin.code}
                    testID={`pickup-bin-${bin.code}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 5,
                        backgroundColor: lid,
                      }}
                    />
                    <Text style={[TYPE.mono, { flex: 1, fontSize: 15 }]}>
                      {bin.code}
                    </Text>
                    <Pill
                      label={back ? "Back" : "Still out"}
                      tone={back ? "sage" : "neutral"}
                      leading={
                        back ? (
                          <Icon
                            name="checkmark"
                            size={10}
                            color={C.sage}
                            weight="bold"
                          />
                        ) : undefined
                      }
                    />
                  </View>
                );
              })}
            </View>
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

          {scannedAll > 0 && !gap.complete ? (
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
          ) : null}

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
            label="Slide to finish pickup"
            testID="finish-pickup"
            busy={busy}
            disabled={!canFinish}
            onConfirm={() => {
              void finish();
            }}
          />
        </View>
      </GlassBar>
    </View>
  );
};

export default PickupScreen;
