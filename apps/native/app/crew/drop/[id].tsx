// Drop-off: on the way, arrived, scan two totes at the door, proof photo (required for a
// contactless drop), then complete. Same steps as the website's Drop-off screen.
import type { Dispatch } from "@arkbins/api-client";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Image, Linking, View } from "react-native";

import { Scanner } from "@/components/scanner";
import {
  Body,
  Button,
  Card,
  Chip,
  ErrorText,
  Field,
  Heading,
  Hint,
  Loading,
  Notice,
  Progress,
  Row,
  Screen,
  Title,
} from "@/components/ui";
import { api } from "@/lib/api";
import { checkDropScan, dropState, stamp } from "@/lib/crew";
import { useFieldOrder } from "@/lib/field-order";
import { failure, send, settle } from "@/lib/http";
import { mapsHref, shortRef, windowText } from "@/lib/shared";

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
  return contactless
    ? "Take photo of drop spot (required)"
    : "Take photo (optional)";
};

// oxlint-disable-next-line complexity -- one phone screen walks arrive, scan, photo and finish (same as the web field screen).
const DropOffScreen = () => {
  const router = useRouter();
  const { id: orderId } = useLocalSearchParams<{ id: string }>();
  const field = useFieldOrder(orderId);
  const [verified, setVerified] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [scanError, setScanError] = useState("");
  const [contactless, setContactless] = useState(true);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  if (field.state === "missing") {
    return (
      <Screen>
        <Heading>Order not found</Heading>
      </Screen>
    );
  }
  if (!field.data) {
    return field.error ? (
      <Screen>
        <ErrorText>{field.error}</ErrorText>
        <Button label="Try again" onPress={() => field.reload()} />
      </Screen>
    ) : (
      <Loading label="Loading the order…" />
    );
  }
  const { order, bins, dispatch } = field.data;
  const param = { param: { id: order.id } };

  if (order.status !== "booked" || dispatch.droppedAt) {
    return (
      <Screen>
        <Title>Drop-off recorded</Title>
        <Card>
          <Row label="Order" value={shortRef(order.id)} />
          <Row
            label="Dropped off"
            value={stamp(dispatch.droppedAt) || order.status.replace("_", " ")}
          />
          <Row
            label="Handoff"
            value={
              dispatch.handoff === "contactless"
                ? "Contactless"
                : "Handed to customer"
            }
          />
          <Row
            label="Totes verified"
            value={dispatch.verifiedCodes.join(", ") || "None"}
          />
          {dispatch.proofNote ? (
            <Row label="Note" value={dispatch.proofNote} />
          ) : null}
          {dispatch.hasProofPhoto ? <Hint>Proof photo saved.</Hint> : null}
        </Card>
      </Screen>
    );
  }
  if (!dispatch.loadedAt) {
    return (
      <Screen>
        <Title>Load the truck first</Title>
        <Body>
          Drop-off opens once every tote for {shortRef(order.id)} is scanned
          onto the truck.
        </Body>
        <Button
          label="Go to Pick & Load"
          onPress={() =>
            router.replace({
              pathname: "/crew/load/[id]",
              params: { id: order.id },
            })
          }
        />
      </Screen>
    );
  }

  const live = new Set(bins.map((b) => b.code));
  const state = dropState(dispatch, live.size, verified.length, contactless);

  const step = async (next: "en_route" | "arrived") => {
    setBusy(true);
    field.setError("");
    const result = await settle(
      api.admin.orders[":id"].dispatch.$post({ ...param, json: { step: next } })
    );
    setBusy(false);
    if (!result.ok) {
      field.setError(failure(result, "Couldn't save that step"));
      return;
    }
    field.patch({ dispatch: (result.body as { dispatch: Dispatch }).dispatch });
  };
  const check = (raw: string) => {
    const next = checkDropScan(raw, live, verified);
    setScanError(next.error);
    if (!next.error) {
      setDraft("");
      setVerified(next.verified);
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
      field.setError(
        uploaded
          ? failure(uploaded, "Couldn't upload the photo")
          : "Couldn't upload the photo"
      );
      return;
    }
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
          handoff: contactless ? "contactless" : "handed",
          note: note.trim() || null,
          verifiedCodes: verified,
        },
      })
    );
    setBusy(false);
    if (!result.ok) {
      field.setError(failure(result, "Couldn't complete the drop-off"));
      return;
    }
    field.reload();
  };

  return (
    <Screen>
      <Title>{shortRef(order.id)}</Title>
      <Body>{order.deliveryAddress}</Body>
      <Hint>
        {windowText(order.deliveryWindow)} · {order.contactPhone}
      </Hint>
      {order.payment === "test" ? <Notice>TEST ORDER.</Notice> : null}
      <Button
        label="Open in Maps"
        tone="secondary"
        onPress={() => {
          void Linking.openURL(mapsHref(order.deliveryAddress));
        }}
      />

      <Card>
        <Heading>1. On the way</Heading>
        {dispatch.enRouteAt ? (
          <Hint>Left {stamp(dispatch.enRouteAt)}</Hint>
        ) : (
          <Button
            label="On the way"
            testID="en-route"
            busy={busy}
            onPress={() => {
              void step("en_route");
            }}
          />
        )}
      </Card>
      <Card>
        <Heading>2. Arrived</Heading>
        {dispatch.arrivedAt ? (
          <Hint>Arrived {stamp(dispatch.arrivedAt)}</Hint>
        ) : (
          <Button
            label="Arrived"
            testID="arrived"
            busy={busy}
            disabled={!dispatch.enRouteAt}
            onPress={() => {
              void step("arrived");
            }}
          />
        )}
      </Card>
      <Card>
        <Heading>3. Scan at the door</Heading>
        <Progress
          label="Totes checked"
          done={Math.min(verified.length, state.required)}
          total={state.required}
          hint="Scan any totes from the stack."
        />
        {dispatch.arrivedAt ? (
          <>
            {scanning ? (
              <Scanner onScan={check} onClose={() => setScanning(false)} />
            ) : (
              <Button
                label="Scan with camera"
                tone="secondary"
                onPress={() => setScanning(true)}
              />
            )}
            <Field
              label="Or type a code"
              value={draft}
              autoCapitalize="characters"
              error={scanError}
              onChangeText={setDraft}
              onSubmitEditing={() => check(draft)}
            />
            <Button
              label="Check code"
              disabled={!draft.trim()}
              onPress={() => check(draft)}
            />
            {verified.length > 0 ? (
              <Hint>Checked: {verified.join(", ")}</Hint>
            ) : null}
          </>
        ) : null}
      </Card>
      <Card>
        <Heading>4. Proof</Heading>
        <View className="flex-row gap-2">
          <Chip
            label="Contactless"
            selected={contactless}
            onPress={() => setContactless(true)}
          />
          <Chip
            label="Handed to customer"
            selected={!contactless}
            onPress={() => setContactless(false)}
          />
        </View>
        <Button
          label={photoLabel(state.photoDone, contactless)}
          tone="secondary"
          busy={busy}
          disabled={!dispatch.arrivedAt}
          onPress={() => {
            void takePhoto("camera");
          }}
        />
        <Button
          label="Choose from photos"
          tone="secondary"
          disabled={busy || !dispatch.arrivedAt}
          onPress={() => {
            void takePhoto("library");
          }}
        />
        {preview ? (
          <Image
            source={{ uri: preview }}
            className="h-48 w-full rounded-xl"
            accessibilityLabel="Drop-off spot"
          />
        ) : null}
        {!preview && state.photoDone ? <Hint>Proof photo saved.</Hint> : null}
        <Field
          label="Note (optional)"
          value={note}
          placeholder="Porch, gate, left by side door"
          maxLength={500}
          multiline
          onChangeText={setNote}
        />
      </Card>
      <ErrorText>{field.error}</ErrorText>
      {state.canComplete ? null : <Hint>{state.hint}</Hint>}
      <Button
        label="Complete drop-off"
        testID="complete-drop"
        busy={busy}
        disabled={!state.canComplete}
        onPress={() => {
          void complete();
        }}
      />
    </Screen>
  );
};

export default DropOffScreen;
