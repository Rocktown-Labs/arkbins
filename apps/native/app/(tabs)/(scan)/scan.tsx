// Scan tab (prototype screen 11): a full-screen camera that reads bin stickers. A known
// sticker opens its bin; a new one joins this order (once the totes are delivered) and opens
// so it can get a room. "Type a code" covers a torn sticker or a phone with no camera.
import { canonicalBinCode } from "@arkbins/api-client";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PAGE_PAD } from "@/components/move/parts";
import { Button, ErrorText, Field, Loading } from "@/components/ui";
import { Icon, ToteIcon } from "@/components/vibrant/kit";
import { haptic } from "@/components/vibrant/motion";
import { useMove } from "@/contexts/move-context";
import { api } from "@/lib/api";
import { scanSummary } from "@/lib/crew";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C, RADIUS, TYPE } from "@/theme/tokens";

const REPEAT_MS = 2500;
const FRAME = 248;

interface LastScan {
  code: string;
  note: string;
  open: boolean;
  donation: boolean;
}

const ScanScreen = () => {
  useStatusBarOnFocus("light");
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // The camera runs only while this tab is on screen.
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );
  const { move, setBins } = useMove();
  const [permission, requestPermission] = useCameraPermissions();
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [last, setLast] = useState<LastScan | null>(null);
  const seen = useRef({ data: "", at: 0 });

  if (!move) {
    return <Loading label="Loading your move" />;
  }
  const orderId = move.order.id;
  const openBin = (code: string) =>
    router.push({ pathname: "/move/bin/[code]", params: { code } });

  const handle = async (raw: string) => {
    const code = canonicalBinCode(raw);
    if (!code) {
      haptic.error();
      setError("That isn't an ArkBins sticker.");
      return;
    }
    setBusy(true);
    setError("");
    const known = move.bins.find((b) => b.code === code);
    if (known) {
      setBusy(false);
      haptic.success();
      setLast({
        code,
        note: `${known.room ?? "No room yet"} · already on this move`,
        open: true,
        donation: known.kind === "donation",
      });
      openBin(code);
      return;
    }
    const lookup = await settle(api.bins[":code"].$get({ param: { code } }));
    if (lookup.ok && lookup.body && "orderId" in lookup.body) {
      setBusy(false);
      setLast({
        code,
        note: "On another move you help with",
        open: false,
        donation: lookup.body.bin.kind === "donation",
      });
      return;
    }
    if (
      lookup.status !== 404 ||
      (lookup.body &&
        "claimable" in lookup.body &&
        lookup.body.error === "This bin is on another move")
    ) {
      setBusy(false);
      haptic.error();
      setError(failure(lookup, "Couldn't look up that sticker."));
      return;
    }
    const added = await settle(
      api.orders[":id"].bins.$post({
        param: { id: orderId },
        json: { codes: [code] },
      })
    );
    setBusy(false);
    if (!(added.ok && added.body && "added" in added.body)) {
      haptic.error();
      setError(failure(added, "Couldn't add that bin."));
      return;
    }
    setBins(added.body.bins);
    const joined = added.body.added.includes(code);
    const bin = added.body.bins.find((b) => b.code === code);
    if (!joined) {
      haptic.error();
      setLast({
        code,
        note: scanSummary(added.body),
        open: false,
        donation: false,
      });
      return;
    }
    haptic.success();
    setLast({
      code,
      note: "Joined this order · pick its room",
      open: true,
      donation: bin?.kind === "donation",
    });
    openBin(code);
  };

  const onScan = (data: string) => {
    const now = Date.now();
    if (
      busy ||
      (seen.current.data === data && now - seen.current.at < REPEAT_MS)
    ) {
      seen.current.at = now;
      return;
    }
    seen.current = { data, at: now };
    void handle(data);
  };

  const submitTyped = () => {
    const code = typed.trim();
    if (!code) {
      return;
    }
    setTyped("");
    setTyping(false);
    void handle(code);
  };

  const granted = permission?.granted ?? false;
  const lastLid = last?.donation ? C.donationRed : C.yellowLid;

  return (
    <View style={{ flex: 1, backgroundColor: C.blackTote }}>
      {granted && focused ? (
        <CameraView
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={(r) => onScan(r.data)}
        />
      ) : null}
      <View
        style={{
          paddingTop: insets.top + 12,
          paddingHorizontal: PAGE_PAD,
          gap: 6,
        }}
      >
        <Text
          style={[
            TYPE.section,
            { color: C.cream, fontSize: 30, lineHeight: 36 },
          ]}
          accessibilityRole="header"
        >
          Scan a bin
        </Text>
        <Text
          style={{
            fontFamily: FONTS.bodyMedium,
            fontSize: 14,
            color: "rgba(255,240,214,0.78)",
          }}
        >
          New stickers join this order. Known ones open their bin.
        </Text>
      </View>
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 18,
        }}
      >
        <View
          style={{
            width: FRAME,
            height: FRAME,
            borderRadius: 28,
            borderCurve: "continuous",
            borderWidth: 3,
            borderColor: C.yellowLid,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {granted ? null : (
            <Icon name="camera.fill" size={34} color="rgba(255,240,214,0.6)" />
          )}
        </View>
        <Text
          style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: C.cream }}
        >
          {granted ? "Point at a bin sticker" : "Camera is off"}
        </Text>
        {permission && !granted && permission.canAskAgain ? (
          <Button
            label="Allow camera"
            compact
            onPress={() => {
              void requestPermission();
            }}
          />
        ) : null}
      </View>
      <View
        style={{
          marginHorizontal: 12,
          marginBottom: insets.bottom + 92,
          padding: 16,
          gap: 12,
          borderRadius: RADIUS.sheet,
          borderCurve: "continuous",
          backgroundColor: C.creamBg,
        }}
      >
        {last ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <ToteIcon size={40} lid={lastLid} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[TYPE.eyebrow, { color: C.sage }]}>
                Last scanned
              </Text>
              <Text style={[TYPE.mono, { color: C.pine, fontSize: 16 }]}>
                {last.code}
              </Text>
              <Text
                numberOfLines={2}
                style={{
                  fontFamily: FONTS.bodyMedium,
                  fontSize: 12.5,
                  color: C.inkSoft,
                }}
              >
                {last.note}
              </Text>
            </View>
          </View>
        ) : null}
        <ErrorText>{error}</ErrorText>
        {typing ? (
          <View style={{ gap: 8 }}>
            <Field
              label="Sticker code"
              value={typed}
              onChangeText={setTyped}
              placeholder="BIN-016"
              autoCapitalize="characters"
              autoCorrect={false}
              autoFocus
              returnKeyType="go"
              onSubmitEditing={submitTyped}
              testID="scan-code-field"
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button
                  label="Cancel"
                  tone="secondary"
                  compact
                  onPress={() => setTyping(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label="Find bin"
                  tone="pine"
                  compact
                  busy={busy}
                  onPress={submitTyped}
                  testID="scan-code-go"
                />
              </View>
            </View>
          </View>
        ) : (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button
                label="Type a code"
                tone="secondary"
                compact
                icon={<Icon name="keyboard" size={14} color={C.pine} />}
                onPress={() => setTyping(true)}
                testID="scan-type-code"
              />
            </View>
            {last?.open ? (
              <View style={{ flex: 1 }}>
                <Button
                  label={`Open ${last.code}`}
                  tone="pine"
                  compact
                  onPress={() => openBin(last.code)}
                />
              </View>
            ) : null}
          </View>
        )}
      </View>
    </View>
  );
};

export default ScanScreen;
