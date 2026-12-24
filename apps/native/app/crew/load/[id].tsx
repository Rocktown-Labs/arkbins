// Pick & Load: scan each tote onto the order, confirm the dollies, then mark the truck
// loaded. Same rules as the website's Pick & Load screen and the server's dispatch checks.
import type { Dispatch } from "@arkbins/api-client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Scanner } from "@/components/scanner";
import {
  Button,
  Card,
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
  Toggle,
} from "@/components/ui";
import { api } from "@/lib/api";
import { loadProgress, plural, scanSummary, stamp } from "@/lib/crew";
import type { AddResult } from "@/lib/crew";
import { useFieldOrder } from "@/lib/field-order";
import { failure, settle } from "@/lib/http";
import { kitName, parseBinCodes, shortRef, windowText } from "@/lib/shared";

const PickLoadScreen = () => {
  const router = useRouter();
  const { id: orderId } = useLocalSearchParams<{ id: string }>();
  const field = useFieldOrder(orderId);
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [dollies, setDollies] = useState(false);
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
  const progress = loadProgress(order, bins);
  const loaded = Boolean(dispatch.loadedAt);
  const param = { param: { id: order.id } };

  const add = async (raw: string) => {
    const codes = parseBinCodes(raw);
    if (codes.length === 0) {
      setFeedback("That isn't an ArkBins sticker code.");
      return;
    }
    if (busy) {
      setFeedback(
        `Still saving the last scan. Scan ${codes.join(", ")} again.`
      );
      return;
    }
    setBusy(true);
    const result = await settle(
      api.orders[":id"].bins.$post({ ...param, json: { codes } })
    );
    setBusy(false);
    if (!result.ok) {
      setFeedback(failure(result, "Couldn't add those codes"));
      return;
    }
    const body = result.body as AddResult;
    setDraft("");
    setFeedback(scanSummary(body));
    field.patch({ bins: body.bins });
  };
  const remove = async (code: string) => {
    setBusy(true);
    const result = await settle(
      api.orders[":id"].bins[":code"].$delete({ param: { id: order.id, code } })
    );
    setBusy(false);
    if (!result.ok) {
      setFeedback(failure(result, `Couldn't remove ${code}`));
      return;
    }
    setFeedback(`Removed ${code}.`);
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
      setFeedback(failure(result, "Couldn't save the load"));
      return;
    }
    setFeedback(next === "loaded" ? "Truck loaded." : "Load reopened.");
    field.patch({ dispatch: (result.body as { dispatch: Dispatch }).dispatch });
  };

  return (
    <Screen>
      <Title>{shortRef(order.id)}</Title>
      <Hint>
        {kitName(order.kit)} · {order.city} · {windowText(order.deliveryWindow)}
      </Hint>
      {order.payment === "test" ? (
        <Notice>TEST ORDER. Don’t load real stock for it.</Notice>
      ) : null}
      <Card>
        <Progress
          label="Totes"
          done={progress.totes}
          total={order.totes}
          hint="Scan each tote's sticker."
        />
        {order.donationTotes > 0 ? (
          <Progress
            label="Red donation bins"
            done={progress.donation}
            total={order.donationTotes}
            hint="DON- stickers."
          />
        ) : null}
        <Toggle
          label={`${plural(order.dollies, "dolly", "dollies")} on the truck`}
          value={dollies}
          onChange={setDollies}
        />
      </Card>
      {loaded ? (
        <Card>
          <Heading>Truck loaded</Heading>
          <Row label="Loaded" value={stamp(dispatch.loadedAt)} />
          <Button
            label="Go to drop-off"
            onPress={() =>
              router.replace({
                pathname: "/crew/drop/[id]",
                params: { id: order.id },
              })
            }
          />
          <Button
            label="Reopen load"
            tone="secondary"
            busy={busy}
            onPress={() => {
              void step("unloaded");
            }}
          />
        </Card>
      ) : (
        <Card>
          <Heading>Scan totes</Heading>
          {scanning ? (
            <Scanner
              onScan={(raw) => {
                void add(raw);
              }}
              onClose={() => setScanning(false)}
            />
          ) : (
            <Button
              label="Scan with camera"
              tone="secondary"
              onPress={() => setScanning(true)}
            />
          )}
          <Field
            label="Or type codes"
            value={draft}
            autoCapitalize="characters"
            placeholder="BIN-042, BIN-043"
            onChangeText={setDraft}
            onSubmitEditing={() => {
              void add(draft);
            }}
          />
          <Button
            label="Add codes"
            busy={busy}
            disabled={!draft.trim()}
            onPress={() => {
              void add(draft);
            }}
          />
          <Button
            label="Mark truck loaded"
            testID="mark-loaded"
            busy={busy}
            disabled={!(progress.complete && dollies)}
            onPress={() => {
              void step("loaded");
            }}
          />
        </Card>
      )}
      {feedback ? <Notice>{feedback}</Notice> : null}
      <Card>
        <Heading>On this order ({bins.length})</Heading>
        {bins.length === 0 ? <Hint>Nothing scanned yet.</Hint> : null}
        {bins.map((bin) => (
          <View
            key={bin.code}
            className="flex-row items-center justify-between"
          >
            <Text className="text-pine-deep text-base">{bin.code}</Text>
            {loaded ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${bin.code}`}
                onPress={() => {
                  void remove(bin.code);
                }}
              >
                <Text className="text-donation text-sm">Remove</Text>
              </Pressable>
            )}
          </View>
        ))}
      </Card>
    </Screen>
  );
};

export default PickLoadScreen;
