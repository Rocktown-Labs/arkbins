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
import type { ReactNode } from "react";
import { ActivityIndicator, Linking, Text, View } from "react-native";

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
import { EmptyState, Icon, Pill, StepHeader } from "@/components/vibrant/kit";
import { PressScale, haptic } from "@/components/vibrant/motion";
import { OtpInput } from "@/components/vibrant/otp";
import type { OtpStatus } from "@/components/vibrant/otp";
import { QrMatrix } from "@/components/vibrant/qr-decal";
import { SlideToConfirm } from "@/components/vibrant/slide";
import { StepPanel } from "@/components/vibrant/step-panel";
import { api } from "@/lib/api";
import {
  checkDropScan,
  doorMethod,
  doorPassQr,
  dropState,
  dropSteps,
  handoffPanels,
  stamp,
} from "@/lib/crew";
import type { DoorMethod, PanelKey } from "@/lib/crew";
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
    body: "Knock. The customer scans the QR on your phone, then one tote.",
  },
};

const FINISH_LABEL: Record<DoorMethod, string> = {
  contactless: "Slide to submit drop-off",
  code: "Slide to close out",
  scan: "Slide to finish drop-off",
};

// The accordion at the door: what each step is called, and what a locked one waits for.
const PANEL: Record<PanelKey, { title: string; waiting: string }> = {
  scan: { title: "Scan one tote", waiting: "" },
  photo: { title: "Photo of the spot", waiting: "Opens after the tote scan" },
  code: { title: "Get their code", waiting: "Opens after the tote scan" },
  pass: { title: "Customer scans your QR", waiting: "" },
  tote: {
    title: "Customer scans a tote",
    waiting: "Opens once the customer scans your QR",
  },
};

const handoffText = (d: Dispatch) => {
  if (d.handoffProof) {
    return PROOF_LABEL[d.handoffProof];
  }
  return d.handoff === "contactless" ? "Contactless" : "Handed to customer";
};

const POLL_MS = 4000;

// 'scan' handoff, step 1: the crew holds this up at the door for the customer to scan.
const PassBody = ({ pass }: { pass: string | null }) => (
  <>
    <Text style={[TYPE.body, { color: C.inkSoft, textAlign: "center" }]}>
      Knock, then hold up your phone. They tap “Scan to receive” in ArkBins and
      scan this.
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
    <Waiting text="Waiting for their scan. This updates by itself." />
  </>
);

const Waiting = ({ text }: { text: string }) => (
  <View
    testID="customer-scan-state"
    style={{
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    }}
  >
    <ActivityIndicator size="small" color={C.coralText} />
    <Text style={[TYPE.label, { color: C.inkSoft }]}>{text}</Text>
  </View>
);

const ScanBody = ({
  scanning,
  draft,
  error,
  onOpen,
  onClose,
  onDraft,
  onCheck,
}: {
  scanning: boolean;
  draft: string;
  error: string;
  onOpen: () => void;
  onClose: () => void;
  onDraft: (text: string) => void;
  onCheck: (raw: string) => void;
}) => (
  <>
    {scanning ? (
      <Scanner onScan={onCheck} onClose={onClose} />
    ) : (
      <Button
        label="Scan with camera"
        icon={<Icon name="qrcode.viewfinder" size={15} color={C.white} />}
        onPress={onOpen}
      />
    )}
    <Field
      label="Or type a code"
      value={draft}
      autoCapitalize="characters"
      placeholder="BIN-042"
      error={error}
      onChangeText={onDraft}
      onSubmitEditing={() => draft.trim() && onCheck(draft)}
      style={[TYPE.mono, { fontSize: 16 }]}
    />
    {draft.trim() ? (
      <Button
        label="Check code"
        tone="soft"
        compact
        onPress={() => onCheck(draft)}
      />
    ) : null}
  </>
);

const PhotoBody = ({
  preview,
  photoDone,
  busy,
  note,
  onNote,
  onTake,
}: {
  preview: string;
  photoDone: boolean;
  busy: boolean;
  note: string;
  onNote: (text: string) => void;
  onTake: (source: "camera" | "library") => void;
}) => (
  <>
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={photoLabel(photoDone, true)}
      disabled={busy}
      feedback="light"
      onPress={() => onTake("camera")}
      style={{
        aspectRatio: 16 / 10,
        borderRadius: RADIUS.card,
        borderCurve: "continuous",
        borderWidth: preview ? 0 : 1.5,
        borderStyle: "dashed",
        borderColor: photoDone ? C.sage : C.creamBorder,
        backgroundColor: photoDone ? C.sageBg : C.creamBg,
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
            name={photoDone ? "checkmark.circle.fill" : "camera.fill"}
            size={30}
            color={photoDone ? C.sage : C.coralText}
          />
          <Text style={[TYPE.body, { fontFamily: FONTS.bodyBold }]}>
            {photoDone ? "Proof photo saved" : photoLabel(false, true)}
          </Text>
        </>
      )}
    </PressScale>
    <View style={{ flexDirection: "row", gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Button
          label={photoDone ? "Retake" : "Camera"}
          tone="secondary"
          compact
          busy={busy}
          onPress={() => onTake("camera")}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Button
          label="From photos"
          tone="secondary"
          compact
          disabled={busy}
          onPress={() => onTake("library")}
        />
      </View>
    </View>
    <Field
      label="Where you left them (optional)"
      value={note}
      placeholder="Porch, gate, left by side door"
      maxLength={500}
      multiline
      onChangeText={onNote}
    />
  </>
);

const CODE_LENGTH = 4;
// After a wrong code the red shake plays, then the slots clear for the next try.
const CLEAR_MS = 700;
const FOLD_MS = 650;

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
  const [codeStatus, setCodeStatus] = useState<OtpStatus>("idle");
  const [codeMsg, setCodeMsg] = useState("");
  // The green match shows for a beat before the code step folds away.
  const [codeFolded, setCodeFolded] = useState(false);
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
  const codeOk = codeStatus === "valid";
  const state = dropState(dispatch, live.size, verified.length, method, codeOk);
  const panels = handoffPanels(
    method,
    dispatch,
    state.scanDone,
    codeOk && codeFolded
  );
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
  // The slide stays locked until the server says the code the customer read out matches.
  const checkCode = async (digits: string) => {
    setCodeStatus("checking");
    setCodeMsg("");
    const result = await settle(
      api.admin.orders[":id"].dropoff.code.$post({
        ...param,
        json: { code: digits },
      })
    );
    if (result.ok) {
      haptic.success();
      setCodeStatus("valid");
      setCodeMsg("Code matches. Slide to close out.");
      setTimeout(() => setCodeFolded(true), FOLD_MS);
      return;
    }
    haptic.error();
    if (result.status === 400) {
      setCodeStatus("invalid");
      setCodeMsg(failure(result, "That code doesn't match."));
      setTimeout(() => setCode((now) => (now === digits ? "" : now)), CLEAR_MS);
      return;
    }
    setCodeStatus("idle");
    setCodeMsg(failure(result, "Couldn't check the code"));
  };
  const enterCode = (digits: string) => {
    setCode(digits);
    setCodeStatus("idle");
    setCodeMsg("");
    if (digits.length === CODE_LENGTH) {
      void checkCode(digits);
    }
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
          ...(method === "code" && codeOk ? { code } : {}),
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

  const summaries: Record<PanelKey, string> = {
    scan: verified.join(", "),
    photo: note.trim() || "Proof photo saved",
    code: "Code matches",
    pass: dispatch.doorPassScannedAt
      ? `Scanned ${stamp(dispatch.doorPassScannedAt)}`
      : "Scanned",
    tote: dispatch.customerReceivedAt
      ? `Received ${stamp(dispatch.customerReceivedAt)}`
      : "",
  };
  const retryCode =
    codeStatus === "idle" && Boolean(codeMsg) && code.length === CODE_LENGTH;
  const bodies: Record<PanelKey, ReactNode> = {
    scan: (
      <ScanBody
        scanning={scanning}
        draft={draft}
        error={scanError}
        onOpen={() => setScanning(true)}
        onClose={() => setScanning(false)}
        onDraft={setDraft}
        onCheck={check}
      />
    ),
    photo: (
      <PhotoBody
        preview={preview}
        photoDone={state.photoDone}
        busy={busy}
        note={note}
        onNote={setNote}
        onTake={(source) => {
          void takePhoto(source);
        }}
      />
    ),
    code: (
      <>
        <Text style={[TYPE.body, { color: C.inkSoft }]}>
          Ask the customer to read the 4-digit code from their app.
        </Text>
        <OtpInput
          label="Customer's code"
          testID="drop-code"
          value={code}
          status={codeStatus}
          message={codeMsg}
          length={CODE_LENGTH}
          autoFocus
          onChange={enterCode}
        />
        {retryCode ? (
          <Button
            label="Check again"
            tone="soft"
            compact
            onPress={() => {
              void checkCode(code);
            }}
          />
        ) : null}
      </>
    ),
    pass: <PassBody pass={dispatch.doorPass} />,
    tote: <Waiting text="Now the customer scans any one tote. Hang tight." />,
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

          {dispatch.arrivedAt
            ? panels.map((panel, i) => (
                <StepPanel
                  key={panel.key}
                  n={i + 1}
                  testID={`panel-${panel.key}`}
                  state={panel.state}
                  title={PANEL[panel.key].title}
                  summary={summaries[panel.key]}
                  waitingFor={PANEL[panel.key].waiting}
                  reopenable={panel.key === "photo"}
                >
                  {bodies[panel.key]}
                </StepPanel>
              ))
            : null}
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
              label={state.canComplete ? FINISH_LABEL[method] : state.lock}
              icon={state.canComplete ? undefined : "lock.fill"}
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
