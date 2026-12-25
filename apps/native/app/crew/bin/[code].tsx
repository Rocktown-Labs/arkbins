// One bin's record: where it is now, its status (available, wash bay, warranty, retired),
// notes and history. An unregistered sticker can be added to the fleet from here.
// v2 look (mockup 04): donation-bin hero with the tilted QR decal, an oversized Mono code,
// status segments, a note card and a floating "Open order" bar.
import type { FleetEvent, FleetStatus, FleetUnit } from "@arkbins/api-client";
import { canonicalBinCode } from "@arkbins/api-client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";

import { GlassBar } from "@/components/nav/glass";
import {
  Button,
  Card,
  ErrorText,
  Field,
  Loading,
  Notice,
  Row,
} from "@/components/ui";
import {
  CreamSheet,
  HeroHeader,
  PushedFallback,
  PHOTOS,
  VibrantScroll,
} from "@/components/vibrant/hero";
import { Icon, Pill, SectionHead, Segments } from "@/components/vibrant/kit";
import { haptic } from "@/components/vibrant/motion";
import { QrDecalCard } from "@/components/vibrant/qr-decal";
import { api } from "@/lib/api";
import {
  FLEET_STATUS_LABEL,
  binKind,
  eventSummary,
  stamp,
  unitLocation,
} from "@/lib/crew";
import type { LiveUse } from "@/lib/crew";
import { failure, settle } from "@/lib/http";
import { shortRef } from "@/lib/shared";
import { C, TYPE } from "@/theme/tokens";

interface UnitRecord {
  code: string;
  events: FleetEvent[];
  live: (LiveUse & { email: string }) | null;
  unit: FleetUnit | null;
}

// Short labels so four segments fit one row; the full label is in FLEET_STATUS_LABEL.
const STATUS_OPTIONS: readonly { key: FleetStatus; label: string }[] = [
  { key: "available", label: "Available" },
  { key: "sanitizing", label: "Wash bay" },
  { key: "warranty", label: "Warranty" },
  { key: "retired", label: "Retired" },
];

const BinHero = ({ code, donation }: { code: string; donation: boolean }) => (
  <HeroHeader photo={PHOTOS.donation} minHeight={470}>
    <View style={{ alignItems: "center", gap: 14, marginTop: 6 }}>
      <QrDecalCard code={code} size={230} donation={donation} />
      <Text
        accessibilityRole="header"
        style={[
          TYPE.mono,
          {
            fontFamily: TYPE.total.fontFamily,
            fontSize: 38,
            letterSpacing: -1.5,
            color: C.cream,
          },
        ]}
      >
        {code}
      </Text>
      <View style={{ alignSelf: "center" }}>
        <Pill
          label={donation ? "Red donation bin" : "Yellow-lid tote"}
          tone={donation ? "red" : "yellow"}
          dot={donation ? C.donationRed : C.yellowLid}
        />
      </View>
    </View>
  </HeroHeader>
);

// oxlint-disable-next-line complexity -- one record: hero, status, note, history and the bar.
const BinScreen = () => {
  const router = useRouter();
  const { code: raw } = useLocalSearchParams<{ code: string }>();
  // Deep links and scanned URLs can carry a non-canonical code (bin42), so
  // the screen, the GET and the register POST all use the canonical form.
  const code = canonicalBinCode(raw) ?? raw;
  const [record, setRecord] = useState<UnitRecord>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const say = (text: string, ok: boolean) => {
    setMessage(text);
    setFailed(!ok);
  };
  const [busy, setBusy] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");

  const load = useCallback(async () => {
    const reply = await settle(
      api.admin.fleet[":code"].$get({ param: { code } })
    );
    if (!reply.ok) {
      setError(failure(reply, "Couldn't load this tote"));
      return;
    }
    setError("");
    setRecord(reply.body as unknown as UnitRecord);
  }, [code]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- load the bin record when the code changes.
    void load();
  }, [load]);

  const patch = async (
    json: { status?: FleetStatus; note?: string },
    done: string
  ) => {
    setBusy(true);
    const reply = await settle(
      api.admin.fleet[":code"].$patch({
        param: { code },
        json: { ...json, expectedUpdatedAt: record?.unit?.updatedAt },
      })
    );
    setBusy(false);
    if (!reply.ok) {
      haptic.error();
      say(failure(reply, "Couldn't save that change"), false);
      return false;
    }
    haptic.success();
    say(done, true);
    await load();
    return true;
  };
  const register = async () => {
    const n = Number(code.split("-")[1]);
    setBusy(true);
    const reply = await settle(
      api.admin.fleet.$post({ json: { kind: binKind(code), from: n, to: n } })
    );
    setBusy(false);
    if (!reply.ok) {
      haptic.error();
      say(failure(reply, "Couldn't register this tote"), false);
      return;
    }
    haptic.success();
    say(`${code} registered.`, true);
    await load();
  };

  if (!record) {
    return error ? (
      <PushedFallback>
        <ErrorText>{error}</ErrorText>
        <Button
          label="Try again"
          onPress={() => {
            void load();
          }}
        />
      </PushedFallback>
    ) : (
      <PushedFallback>
        <Loading label={`Loading ${code}…`} />
      </PushedFallback>
    );
  }
  const { unit, live, events } = record;
  const where = unitLocation(
    unit,
    live ? { ...live, loaded: Boolean(live.loaded) } : null
  );
  const tone = failed ? "coral" : "sage";

  if (!unit) {
    return (
      <View style={{ flex: 1, backgroundColor: C.creamBg }}>
        <VibrantScroll clearance="pushedWithBar">
          <BinHero code={code} donation={binKind(code) === "donation"} />
          <CreamSheet>
            <Text style={TYPE.section}>Not in the fleet yet</Text>
            <Text style={[TYPE.body, { color: C.inkSoft }]}>
              Register this sticker so it can be scanned onto orders.
            </Text>
            {message ? <Notice tone={tone}>{message}</Notice> : null}
          </CreamSheet>
        </VibrantScroll>
        <GlassBar>
          <View style={{ flex: 1 }}>
            <Button
              label={`Register ${code}`}
              testID="register-bin"
              busy={busy}
              icon={<Icon name="plus" size={15} color={C.white} />}
              onPress={() => {
                void register();
              }}
            />
          </View>
        </GlassBar>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: C.creamBg }}>
      <VibrantScroll clearance={live ? "pushedWithBar" : "pushed"}>
        <BinHero code={unit.code} donation={unit.kind === "donation"} />
        <CreamSheet>
          {message ? <Notice tone={tone}>{message}</Notice> : null}
          <Card>
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <Icon name="mappin.and.ellipse" size={18} color={C.coralText} />
              <View style={{ flex: 1 }}>
                <Text style={TYPE.cardTitle}>{where?.label ?? "Unknown"}</Text>
                {where?.detail ? (
                  <Text style={[TYPE.body, { color: C.inkSoft }]}>
                    {where.detail}
                  </Text>
                ) : null}
              </View>
            </View>
            <Row label="Rentals" value={String(unit.turns)} mono />
            {unit.receiptRef ? (
              <Row label="Receipt" value={unit.receiptRef} mono />
            ) : null}
          </Card>

          <SectionHead
            title="Status"
            aside={live ? "Locked" : FLEET_STATUS_LABEL[unit.status]}
          />
          <View
            pointerEvents={busy || live ? "none" : "auto"}
            style={{ opacity: live ? 0.5 : 1 }}
          >
            <Segments
              label="Bin status"
              options={STATUS_OPTIONS}
              value={unit.status}
              onChange={(status) => {
                if (status === unit.status) {
                  return;
                }
                void patch(
                  { status },
                  `Status set to ${FLEET_STATUS_LABEL[status]}.`
                );
              }}
            />
          </View>
          {live ? (
            <Text style={TYPE.label}>
              Status changes wait until the bin is back from its order.
            </Text>
          ) : null}

          <SectionHead title="Note" />
          <Card tone="cream">
            {unit.note ? (
              <Text
                style={[
                  TYPE.body,
                  { fontFamily: TYPE.cardTitle.fontFamily, fontSize: 16 },
                ]}
              >
                “{unit.note}”
              </Text>
            ) : null}
            <Field
              label="Add a note"
              value={noteDraft}
              maxLength={500}
              multiline
              onChangeText={setNoteDraft}
            />
            <Button
              label="Save note"
              tone="secondary"
              compact
              busy={busy}
              disabled={!noteDraft.trim()}
              onPress={() => {
                void patch({ note: noteDraft.trim() }, "Note added.").then(
                  (ok) => {
                    if (ok) {
                      setNoteDraft("");
                    }
                    return null;
                  }
                );
              }}
            />
          </Card>

          <SectionHead title="History" aside={`${events.length}`} />
          <Card>
            {events.length === 0 ? (
              <Text style={[TYPE.body, { color: C.inkSoft }]}>
                No events yet.
              </Text>
            ) : null}
            {events.map((event) => (
              <View
                key={event.id}
                style={{
                  flexDirection: "row",
                  gap: 10,
                  alignItems: "flex-start",
                }}
              >
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    marginTop: 6,
                    backgroundColor: C.coral,
                  }}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={TYPE.body}>{eventSummary(event)}</Text>
                  <Text style={[TYPE.mono, { fontSize: 11.5, color: C.sage }]}>
                    {stamp(event.createdAt)}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        </CreamSheet>
      </VibrantScroll>
      {live ? (
        <GlassBar>
          <View style={{ flex: 1 }}>
            <Button
              label={`Open order ${shortRef(live.orderId)}`}
              icon={<Icon name="shippingbox.fill" size={15} color={C.white} />}
              onPress={() =>
                router.push({
                  pathname: "/crew/load/[id]",
                  params: { id: live.orderId },
                })
              }
            />
          </View>
        </GlassBar>
      ) : null}
    </View>
  );
};

export default BinScreen;
