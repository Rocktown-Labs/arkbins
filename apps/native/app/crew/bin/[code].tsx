// One bin's record: where it is now, its status (available, wash bay, warranty, retired),
// notes and history. An unregistered sticker can be added to the fleet from here.
import type { FleetEvent, FleetStatus, FleetUnit } from "@arkbins/api-client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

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
  Row,
  Screen,
  Title,
} from "@/components/ui";
import { api } from "@/lib/api";
import {
  FLEET_STATUSES,
  FLEET_STATUS_LABEL,
  binKind,
  eventSummary,
  stamp,
  unitLocation,
} from "@/lib/crew";
import type { LiveUse } from "@/lib/crew";
import { failure, settle } from "@/lib/http";
import { shortRef } from "@/lib/shared";

interface UnitRecord {
  code: string;
  events: FleetEvent[];
  live: (LiveUse & { email: string }) | null;
  unit: FleetUnit | null;
}

const BinScreen = () => {
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code: string }>();
  const [record, setRecord] = useState<UnitRecord>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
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
      setMessage(failure(reply, "Couldn't save that change"));
      return false;
    }
    setMessage(done);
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
      setMessage(failure(reply, "Couldn't register this tote"));
      return;
    }
    setMessage(`${code} registered.`);
    await load();
  };

  if (!record) {
    return error ? (
      <Screen>
        <ErrorText>{error}</ErrorText>
        <Button
          label="Try again"
          onPress={() => {
            void load();
          }}
        />
      </Screen>
    ) : (
      <Loading label={`Loading ${code}…`} />
    );
  }
  const { unit, live, events } = record;
  const where = unitLocation(
    unit,
    live ? { ...live, loaded: Boolean(live.loaded) } : null
  );

  if (!unit) {
    return (
      <Screen>
        <Title>{code} isn’t in the fleet yet</Title>
        <Body>Register this sticker so it can be scanned onto orders.</Body>
        <Button
          label={`Register ${code}`}
          testID="register-bin"
          busy={busy}
          onPress={() => {
            void register();
          }}
        />
        {message ? <Notice>{message}</Notice> : null}
      </Screen>
    );
  }
  return (
    <Screen>
      <Title>{unit.code}</Title>
      <Card>
        <Row label="Where" value={where?.label ?? "Unknown"} />
        {where?.detail ? <Hint>{where.detail}</Hint> : null}
        <Row
          label="Type"
          value={unit.kind === "donation" ? "Red donation bin" : "Tote"}
        />
        <Row label="Rentals" value={String(unit.turns)} />
        {unit.receiptRef ? (
          <Row label="Receipt" value={unit.receiptRef} />
        ) : null}
        {live ? (
          <Button
            label={`Open order ${shortRef(live.orderId)}`}
            tone="secondary"
            onPress={() =>
              router.push({
                pathname: "/crew/load/[id]",
                params: { id: live.orderId },
              })
            }
          />
        ) : null}
      </Card>
      <Card>
        <Heading>Status</Heading>
        <View className="flex-row flex-wrap gap-2">
          {FLEET_STATUSES.map((status) => (
            <Chip
              key={status}
              label={FLEET_STATUS_LABEL[status]}
              selected={unit.status === status}
              disabled={busy || Boolean(live)}
              onPress={() => {
                void patch(
                  { status },
                  `Status set to ${FLEET_STATUS_LABEL[status]}.`
                );
              }}
            />
          ))}
        </View>
        {live ? (
          <Hint>Status changes wait until the bin is back from its order.</Hint>
        ) : null}
      </Card>
      <Card>
        <Heading>Note</Heading>
        {unit.note ? <Body>{unit.note}</Body> : null}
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
          busy={busy}
          disabled={!noteDraft.trim()}
          onPress={() => {
            void patch({ note: noteDraft.trim() }, "Note added.").then((ok) => {
              if (ok) {
                setNoteDraft("");
              }
              return null;
            });
          }}
        />
      </Card>
      {message ? <Notice>{message}</Notice> : null}
      <Card>
        <Heading>History</Heading>
        {events.length === 0 ? <Hint>No events yet.</Hint> : null}
        {events.map((event) => (
          <View key={event.id} className="gap-0.5">
            <Body>{eventSummary(event)}</Body>
            <Hint>{stamp(event.createdAt)}</Hint>
          </View>
        ))}
      </Card>
    </Screen>
  );
};

export default BinScreen;
