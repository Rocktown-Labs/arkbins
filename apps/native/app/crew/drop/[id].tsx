// Drop-off: on the way, slide to arrive, then only the handoff the customer chose when they
// booked. Contactless: scan one tote, photo the spot, submit. Code: scan one tote, enter the
// 4-digit code they read out, close out. Scan: knock and show the door pass QR; the customer
// scans it, then one tote, in their app. Orders from before the choice go contactless.
// v2 look (spec 8.7): single-row step header, glass status card on the hero, a 16:10 photo
// tile and a pine celebration once the drop-off is recorded.
import type { Dispatch } from "@arkbins/api-client";
import { Image } from "expo-image";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Text, View } from "react-native";

import { GlassBar, GlassSurface } from "@/components/nav/glass";
import { Scanner } from "@/components/scanner";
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
import {
  EmptyState,
  Icon,
  Pill,
  SectionHead,
  StepHeader,
} from "@/components/vibrant/kit";
import { PressScale, haptic } from "@/components/vibrant/motion";
import { QrMatrix } from "@/components/vibrant/qr-decal";
import { SlideToConfirm } from "@/components/vibrant/slide";
import { api } from "@/lib/api";
import {
  checkDropScan,
  doorMethod,
  doorPassQr,
  dropState,
  dropSteps,
  stamp,
} from "@/lib/crew";
import type { DoorMethod } from "@/lib/crew";
import { useFieldOrder } from "@/lib/field-order";
import { FONTS } from "@/lib/fonts";
import { failure, send, settle } from "@/lib/http";
import { receiveOption } from "@/lib/receiving";
import { mapsHref, shortRef, windowText } from "@/lib/shared";
import { C, RADIUS, TYPE } from "@/theme/tokens";

// Same rule as the web (bin-photos.tsx): phone photos run well past the server's 5 MB cap,
// so send a JPEG no wider or taller than 1600px.
const MAX_EDGE = 1600;
const shrinkPhoto = async (asset: ImagePicker.ImagePickerAsset) => {
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > MAX_EDGE) {
    context.resize(
      asset.width >= asset.height ? { width: MAX_EDGE } : { height: MAX_EDGE }
    );
  }
  const image = await context.renderAsync();
  return image.saveAsync({ compress: 0.82, format: SaveFormat.JPEG });
};

const photoLabel = (photoDone: boolean, contactless: boolean) => {
  if (photoDone) {
    return "Retake photo";
  }
  return contactless ? "Take photo (required)" : "Take photo (optional)";
};

const PROOF_LABEL: Record<NonNullable<Dispatch["handoffProof"]>, string> = {
  code: "Customer's code",
  crew_scan: "Handed to customer",
  customer_scan: "Customer scanned a tote",
  photo: "Contactless, photo saved",
};

// What the crew sees before arrival: the one handoff this customer picked.
const AHEAD: Record<DoorMethod, { title: string; body: string }> = {
  contactless: {
    title: "Contactless drop",
    body: "Scan one tote, photograph where you left them, then submit.",
  },
  code: {
    title: "Customer gives a code",
    body: "Scan one tote, then ask for the 4-digit code in their app.",
  },
  scan: {
    title: "Customer scans to receive",
    body: "Knock. They scan the code on your phone, then one tote.",
  },
};

const FINISH_LABEL: Record<DoorMethod, string> = {
  contactless: "Slide to submit drop-off",
  code: "Slide to close out",
  scan: "Slide to finish drop-off",
};

const handoffText = (d: Dispatch) => {
  if (d.handoffProof) {
    return PROOF_LABEL[d.handoffProof];
  }
  return d.handoff === "contactless" ? "Contactless" : "Handed to customer";
};

const POLL_MS = 4000;

// A finished step folds into one line, so only the current step is open on the screen.
const DoneRow = ({ label }: { label: string }) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: RADIUS.chip,
      backgroundColor: C.sageBg,
    }}
  >
    <Icon name="checkmark.circle.fill" size={18} color={C.sage} />
    <Text style={[TYPE.body, { flex: 1, fontFamily: FONTS.bodyBold }]}>
      {label}
    </Text>
  </View>
);

// 'scan' handoff: the crew holds this up at the door. The customer scans it, then a tote.
const DoorPass = ({
  pass,
  received,
}: {
  pass: string | null;
  received: string | null;
}) => {
  if (received) {
    return <DoneRow label={`Received by the customer ${stamp(received)}`} />;
  }
  return (
    <Card>
      <Text style={[TYPE.cardTitle, { textAlign: "center" }]}>
        Knock, then hold up your phone
      </Text>
      <Text style={[TYPE.body, { color: C.inkSoft, textAlign: "center" }]}>
        They tap “Scan to receive” in ArkBins, scan this code, then any one
        tote.
      </Text>
      {pass ? (
        <View
          testID="door-pass"
          accessible
          accessibilityLabel="Door pass QR code"
          style={{
            alignSelf: "center",
            padding: 12,
            borderRadius: RADIUS.card,
            borderCurve: "continuous",
            backgroundColor: C.white,
          }}
        >
          <QrMatrix value={doorPassQr(pass)} size={220} color={C.pineDeep} />
        </View>
      ) : (
        <Loading label="Making the door code…" />
      )}
      <View
        testID="customer-scan-state"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        }}
      >
        <Icon name="hourglass" size={15} color={C.coralText} />
        <Text style={[TYPE.label, { color: C.inkSoft }]}>
          Waiting for their scan. This updates by itself.
        </Text>
      </View>
    </Card>
  );
};

const BigCheck = () => (
  <View
    style={{
      width: 76,
      height: 76,
      borderRadius: 38,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: C.coral,
      boxShadow:
        "0 0 0 8px rgba(255,152,104,0.22), 0 14px 26px -8px rgba(0,0,0,0.45)",
      marginBottom: 6,
    }}
  >
    <Icon name="checkmark" size={36} color={C.pineDeep} weight="heavy" />
  </View>
);

// oxlint-disable-next-line complexity -- one phone screen walks arrive, scan, photo and finish (same as the web field screen).
const DropOffScreen = () => {
  const router = useRouter();
  const { id: orderId } = useLocalSearchParams<{ id: string }>();
  const field = useFieldOrder(orderId);
  const [verified, setVerified] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [scanError, setScanError] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  // A 'scan' handoff waits on the customer's phone: check every few seconds until it lands.
  const d = field.data?.dispatch;
  const waiting = Boolean(
    d?.receiveMethod === "scan" &&
    d.arrivedAt &&
    !d.customerReceivedAt &&
    !d.droppedAt
  );
  const { reload } = field;
  useEffect(() => {
    if (!waiting) {
      return;
    }
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, reload]);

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
  const param = { param: { id: order.id } };

  // A cancelled or picked-up order was never dropped off: no celebration.
  if (order.status !== "booked" && !dispatch.droppedAt) {
    return (
      <PushedFallback>
        <EmptyState
          icon={<Icon name="archivebox.fill" size={30} color={C.coral} />}
          title="Order closed"
          body={`${shortRef(order.id)} is ${order.status.replace("_", " ")}. There is nothing to drop off.`}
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
  if (dispatch.droppedAt) {
    return (
      <View style={{ flex: 1, backgroundColor: C.creamBg }}>
        <VibrantScroll clearance="pushedWithBar">
          <HeroHeader
            minHeight={340}
            top={<BigCheck />}
            eyebrow={shortRef(order.id)}
            title="Dropped"
            highlight="off."
          >
            <Text
              style={{
                fontFamily: FONTS.bodyMedium,
                fontSize: 14,
                color: "rgba(255,240,214,0.8)",
              }}
            >
              {stamp(dispatch.droppedAt) || order.status.replace("_", " ")}
            </Text>
          </HeroHeader>
          <CreamSheet>
            <Card>
              <Row label="Order" value={shortRef(order.id)} mono />
              <Row label="Handoff" value={handoffText(dispatch)} />
              <Row
                label="Totes verified"
                value={dispatch.verifiedCodes.join(", ") || "None"}
                mono
              />
              {dispatch.proofNote ? (
                <Row label="Note" value={dispatch.proofNote} />
              ) : null}
              {dispatch.hasProofPhoto ? (
                <Pill
                  label="Proof photo saved"
                  tone="sage"
                  leading={<Icon name="camera.fill" size={11} color={C.sage} />}
                />
              ) : null}
            </Card>
          </CreamSheet>
        </VibrantScroll>
        <GlassBar>
          <View style={{ flex: 1 }}>
            <Button
              label="Back to the board"
              tone="pine"
              onPress={() => router.back()}
            />
          </View>
        </GlassBar>
      </View>
    );
  }
  if (!dispatch.loadedAt) {
    return (
      <PushedFallback>
        <EmptyState
          icon={<Icon name="shippingbox.fill" size={30} color={C.coral} />}
          title="Load the truck first"
          body={`Drop-off opens once every tote for ${shortRef(order.id)} is scanned onto the truck.`}
          action={
            <Button
              label="Go to Pick & Load"
              onPress={() =>
                router.replace({
                  pathname: "/crew/load/[id]",
                  params: { id: order.id },
                })
              }
            />
          }
        />
      </PushedFallback>
    );
  }

  const live = new Set(bins.map((b) => b.code));
  const method = doorMethod(dispatch.receiveMethod);
  const state = dropState(dispatch, live.size, verified.length, method, code);
  const steps = dropSteps(method);
  let current = 4;
  if (!dispatch.enRouteAt) {
    current = 0;
  } else if (!dispatch.arrivedAt) {
    current = 1;
  } else if (!state.scanDone) {
    current = 2;
  } else if (!state.canComplete) {
    current = 3;
  }

  const step = async (next: "en_route" | "arrived") => {
    setBusy(true);
    field.setError("");
    const result = await settle(
      api.admin.orders[":id"].dispatch.$post({ ...param, json: { step: next } })
    );
    setBusy(false);
    if (!result.ok) {
      haptic.error();
      field.setError(failure(result, "Couldn't save that step"));
      return;
    }
    field.patch({ dispatch: (result.body as { dispatch: Dispatch }).dispatch });
  };
  const check = (raw: string) => {
    const next = checkDropScan(raw, live, verified);
    setScanError(next.error);
    if (next.error) {
      haptic.error();
      return;
    }
    haptic.success();
    setDraft("");
    setVerified(next.verified);
  };
  const takePhoto = async (source: "camera" | "library") => {
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ["images"],
      quality: 0.6,
    };
    if (source === "camera") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        field.setError("Allow the camera to take the drop-off photo.");
        return;
      }
    }
    const picked =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset) {
      return;
    }
    setBusy(true);
    const uploaded = await (async () => {
      try {
        // Like the web, fall back to the original file if resizing fails; the server still
        // checks the type and size.
        const small = await shrinkPhoto(asset).catch(() => null);
        const file = await fetch(small?.uri ?? asset.uri);
        const blob = await file.blob();
        const reply = await send<{
          dispatch?: Dispatch;
          error?: string;
        } | null>(api.admin.orders[":id"].dropoff.photo.$url(param), {
          method: "POST",
          body: blob,
          headers: {
            "Content-Type": small
              ? "image/jpeg"
              : (asset.mimeType ?? "image/jpeg"),
          },
        });
        return reply;
      } catch {
        return null;
      }
    })();
    setBusy(false);
    if (!(uploaded?.ok && uploaded.body?.dispatch)) {
      haptic.error();
      field.setError(
        uploaded
          ? failure(uploaded, "Couldn't upload the photo")
          : "Couldn't upload the photo"
      );
      return;
    }
    haptic.success();
    field.setError("");
    setPreview(asset.uri);
    field.patch({ dispatch: uploaded.body.dispatch });
  };
  const complete = async () => {
    setBusy(true);
    field.setError("");
    const result = await settle(
      api.admin.orders[":id"].dropoff.$post({
        ...param,
        json: {
          handoff: method === "contactless" ? "contactless" : "handed",
          note: method === "contactless" ? note.trim() || null : null,
          verifiedCodes: verified,
          ...(method === "code" ? { code } : {}),
        },
      })
    );
    setBusy(false);
    if (!result.ok) {
      haptic.error();
      field.setError(failure(result, "Couldn't complete the drop-off"));
      return;
    }
    haptic.success();
    field.reload();
  };

  const statusLine = (() => {
    if (dispatch.arrivedAt) {
      return `Arrived ${stamp(dispatch.arrivedAt)}`;
    }
    if (dispatch.enRouteAt) {
      return `On the way since ${stamp(dispatch.enRouteAt)}`;
    }
    return "Not started";
  })();

  return (
    <View style={{ flex: 1, backgroundColor: C.creamBg }}>
      <VibrantScroll clearance="pushedWithBar">
        <HeroHeader
          photo={PHOTOS.crates}
          minHeight={330}
          eyebrow={`${shortRef(order.id)} · ${windowText(order.deliveryWindow)}`}
          title="Drop at"
          highlight={`${order.city}.`}
        >
          <GlassSurface
            onPhoto
            style={{
              marginTop: 8,
              borderRadius: RADIUS.card,
              borderCurve: "continuous",
              padding: 14,
              gap: 10,
              overflow: "hidden",
            }}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
            >
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: dispatch.arrivedAt ? C.coral : C.cream,
                }}
              />
              <Text style={[TYPE.eyebrow, { color: C.cream, flex: 1 }]}>
                {statusLine}
              </Text>
            </View>
            <Text
              style={{
                fontFamily: FONTS.bodyBold,
                fontSize: 15,
                color: C.cream,
              }}
            >
              {order.deliveryAddress}
            </Text>
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <Text
                style={[
                  TYPE.mono,
                  { flex: 1, fontSize: 13, color: "rgba(255,240,214,0.85)" },
                ]}
              >
                {order.contactPhone}
              </Text>
              <PressScale
                accessibilityRole="link"
                accessibilityLabel="Open in Maps"
                feedback="light"
                onPress={() => {
                  void Linking.openURL(mapsHref(order.deliveryAddress));
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  height: 34,
                  paddingHorizontal: 12,
                  borderRadius: 17,
                  backgroundColor: C.coral,
                }}
              >
                <Icon name="map.fill" size={13} color={C.pineDeep} />
                <Text
                  style={{
                    fontFamily: FONTS.bodyHeavy,
                    fontSize: 12.5,
                    color: C.pineDeep,
                  }}
                >
                  Maps
                </Text>
              </PressScale>
            </View>
          </GlassSurface>
        </HeroHeader>
        <CreamSheet>
          <StepHeader compact current={current} steps={steps} />
          {order.payment === "test" ? (
            <Notice tone="coral">TEST ORDER.</Notice>
          ) : null}

          {dispatch.arrivedAt ? null : (
            <Card>
              <View
                testID="receive-choice"
                style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: C.pine,
                  }}
                >
                  <Icon
                    name={receiveOption(method)?.icon ?? "shippingbox.fill"}
                    size={17}
                    color={C.cream}
                  />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={{
                      fontFamily: FONTS.bodyBold,
                      fontSize: 16,
                      color: C.pine,
                    }}
                  >
                    {AHEAD[method].title}
                  </Text>
                  <Text style={[TYPE.label, { color: C.inkSoft }]}>
                    {AHEAD[method].body}
                  </Text>
                </View>
              </View>
            </Card>
          )}

          {dispatch.arrivedAt && method === "scan" ? (
            <DoorPass
              pass={dispatch.doorPass}
              received={dispatch.customerReceivedAt}
            />
          ) : null}

          {dispatch.arrivedAt && method !== "scan" && state.scanDone ? (
            <DoneRow label={`Scanned ${verified.join(", ")}`} />
          ) : null}
          {dispatch.arrivedAt && method !== "scan" && !state.scanDone ? (
            <>
              <SectionHead title="Scan one tote" />
              <Card>
                {scanning ? (
                  <Scanner onScan={check} onClose={() => setScanning(false)} />
                ) : (
                  <Button
                    label="Scan with camera"
                    icon={
                      <Icon
                        name="qrcode.viewfinder"
                        size={15}
                        color={C.white}
                      />
                    }
                    onPress={() => setScanning(true)}
                  />
                )}
                <Field
                  label="Or type a code"
                  value={draft}
                  autoCapitalize="characters"
                  placeholder="BIN-042"
                  error={scanError}
                  onChangeText={setDraft}
                  onSubmitEditing={() => draft.trim() && check(draft)}
                  style={[TYPE.mono, { fontSize: 16 }]}
                />
                {draft.trim() ? (
                  <Button
                    label="Check code"
                    tone="soft"
                    compact
                    onPress={() => check(draft)}
                  />
                ) : null}
              </Card>
            </>
          ) : null}

          {dispatch.arrivedAt && state.scanDone && method === "code" ? (
            <>
              <SectionHead title="Get their code" />
              <Card>
                <Text style={[TYPE.body, { color: C.inkSoft }]}>
                  Ask the customer to read the 4-digit code from their app.
                </Text>
                <Field
                  label="Customer's code"
                  testID="drop-code"
                  value={code}
                  placeholder="0000"
                  keyboardType="number-pad"
                  maxLength={4}
                  onChangeText={(text) => setCode(text.replaceAll(/\D/gu, ""))}
                  style={[TYPE.mono, { fontSize: 28, letterSpacing: 10 }]}
                />
              </Card>
            </>
          ) : null}

          {dispatch.arrivedAt && state.scanDone && method === "contactless" ? (
            <>
              <SectionHead title="Photo of the spot" />
              <Card>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={photoLabel(state.photoDone, true)}
                  disabled={busy}
                  feedback="light"
                  onPress={() => {
                    void takePhoto("camera");
                  }}
                  style={{
                    aspectRatio: 16 / 10,
                    borderRadius: RADIUS.card,
                    borderCurve: "continuous",
                    borderWidth: preview ? 0 : 1.5,
                    borderStyle: "dashed",
                    borderColor: state.photoDone ? C.sage : C.creamBorder,
                    backgroundColor: state.photoDone ? C.sageBg : C.creamBg,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    overflow: "hidden",
                  }}
                >
                  {preview ? (
                    <Image
                      source={{ uri: preview }}
                      contentFit="cover"
                      style={{ position: "absolute", inset: 0 }}
                      accessibilityLabel="Drop-off spot"
                    />
                  ) : (
                    <>
                      <Icon
                        name={
                          state.photoDone
                            ? "checkmark.circle.fill"
                            : "camera.fill"
                        }
                        size={30}
                        color={state.photoDone ? C.sage : C.coralText}
                      />
                      <Text style={[TYPE.body, { fontFamily: FONTS.bodyBold }]}>
                        {state.photoDone
                          ? "Proof photo saved"
                          : photoLabel(false, true)}
                      </Text>
                    </>
                  )}
                </PressScale>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      label={state.photoDone ? "Retake" : "Camera"}
                      tone="secondary"
                      compact
                      busy={busy}
                      onPress={() => {
                        void takePhoto("camera");
                      }}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      label="From photos"
                      tone="secondary"
                      compact
                      disabled={busy}
                      onPress={() => {
                        void takePhoto("library");
                      }}
                    />
                  </View>
                </View>
                <Field
                  label="Where you left them (optional)"
                  value={note}
                  placeholder="Porch, gate, left by side door"
                  maxLength={500}
                  multiline
                  onChangeText={setNote}
                />
              </Card>
            </>
          ) : null}

          {state.canComplete ? null : (
            <Text style={[TYPE.label, { textAlign: "center" }]}>
              {state.hint}
            </Text>
          )}
        </CreamSheet>
      </VibrantScroll>
      <GlassBar>
        <View style={{ flex: 1, gap: 8 }}>
          <ErrorText>{field.error}</ErrorText>
          {current === 0 ? (
            <Button
              label="On the way"
              testID="en-route"
              busy={busy}
              icon={<Icon name="truck.box.fill" size={15} color={C.white} />}
              onPress={() => {
                void step("en_route");
              }}
            />
          ) : null}
          {current === 1 ? (
            <SlideToConfirm
              label="Slide to arrive"
              testID="arrived"
              icon="mappin.and.ellipse"
              busy={busy}
              onConfirm={() => {
                void step("arrived");
              }}
            />
          ) : null}
          {current >= 2 ? (
            <SlideToConfirm
              label={FINISH_LABEL[method]}
              testID="complete-drop"
              busy={busy}
              disabled={!state.canComplete}
              onConfirm={() => {
                void complete();
              }}
            />
          ) : null}
        </View>
      </GlassBar>
    </View>
  );
};

export default DropOffScreen;
