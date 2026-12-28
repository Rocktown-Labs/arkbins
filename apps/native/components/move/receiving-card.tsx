// How this delivery is received, on the Move tab. The owner picks or changes the method until
// the crew arrives and sees their 4-digit code; for a scan handoff anyone on the move scans
// the code on the crew's phone, then one tote; after a contactless drop it shows the photo.
import type { ReceiveMethod, Receiving } from "@arkbins/api-client";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";

import { WhiteCard } from "@/components/move/parts";
import { Scanner } from "@/components/scanner";
import { Button, ErrorText } from "@/components/ui";
import { Icon } from "@/components/vibrant/kit";
import { PressScale, haptic } from "@/components/vibrant/motion";
import { useMove } from "@/contexts/move-context";
import { api, authHeaders } from "@/lib/api";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import { isDoorPass, RECEIVE_OPTIONS, receiveOption } from "@/lib/receiving";
import { C, RADIUS, TYPE } from "@/theme/tokens";

const POLL_MS = 8000;

const changeLabel = (picking: boolean, chosen: boolean) => {
  if (picking) {
    return chosen ? "Keep it as is" : "Not now";
  }
  return chosen ? "Change" : "Choose";
};

const readBody = (body: unknown) =>
  (body as { receiving?: Receiving } | null)?.receiving ?? null;

const awaitingScan = (r: Receiving) =>
  r.method === "scan" &&
  Boolean(r.arrivedAt) &&
  !r.customerReceivedAt &&
  !r.droppedAt;

const cardTitle = (r: Receiving) => {
  if (r.droppedAt) {
    return "Delivered";
  }
  if (r.customerReceivedAt) {
    return "Received. The crew is finishing up.";
  }
  if (r.arrivedAt) {
    return "The crew is at your door";
  }
  if (r.enRouteAt) {
    return "The crew is on the way";
  }
  return "How you’ll receive it";
};

// Two scans at the door: the pass on the crew's phone (proof you met them), then any tote.
const ScanToReceive = ({
  busy,
  pass,
  onPass,
  onTote,
}: {
  busy: boolean;
  pass: string;
  onPass: (raw: string) => void;
  onTote: (raw: string) => void;
}) => {
  const [scanning, setScanning] = useState(false);
  const stepTwo = Boolean(pass);
  if (scanning) {
    return (
      <Scanner
        onScan={(raw) => {
          setScanning(false);
          (stepTwo ? onTote : onPass)(raw);
        }}
        onClose={() => setScanning(false)}
      />
    );
  }
  return (
    <View style={{ gap: 8 }}>
      <Text style={[TYPE.label, { color: C.inkSoft }]}>
        {stepTwo
          ? "Step 2 of 2: scan any tote from the stack."
          : "Step 1 of 2: scan the code on the crew’s phone."}
      </Text>
      <Button
        label={stepTwo ? "Scan a tote" : "Scan the crew’s phone"}
        testID={stepTwo ? "receive-scan-tote" : "receive-scan"}
        busy={busy}
        icon={<Icon name="qrcode.viewfinder" size={15} color={C.white} />}
        onPress={() => setScanning(true)}
      />
    </View>
  );
};

const MethodPicker = ({
  current,
  busy,
  onPick,
}: {
  current: ReceiveMethod | null;
  busy: boolean;
  onPick: (method: ReceiveMethod) => void;
}) =>
  RECEIVE_OPTIONS.map((o) => (
    <PressScale
      key={o.method}
      testID={`receive-pick-${o.method}`}
      accessibilityRole="radio"
      accessibilityState={{ selected: current === o.method }}
      accessibilityLabel={o.title}
      feedback="select"
      disabled={busy}
      onPress={() => onPick(o.method)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 12,
        borderRadius: RADIUS.chip,
        borderWidth: 2,
        borderColor: current === o.method ? C.pine : C.creamBorder,
      }}
    >
      <Icon name={o.icon} size={17} color={C.pine} />
      <View style={{ flex: 1 }}>
        <Text
          style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: C.pine }}
        >
          {o.title}
        </Text>
        <Text style={[TYPE.label, { color: C.inkSoft }]}>{o.body}</Text>
      </View>
    </PressScale>
  ));

const shownCode = (r: Receiving) =>
  r.method === "code" && !r.droppedAt ? (r.code ?? "") : "";

const iconFor = (option: ReturnType<typeof receiveOption>) =>
  option?.icon ?? "shippingbox.fill";

const CodeBadge = ({ code }: { code: string }) =>
  code ? (
    <View
      testID="receive-code"
      accessible
      accessibilityLabel={`Your code is ${code.split("").join(" ")}`}
      style={{
        alignSelf: "flex-start",
        paddingVertical: 10,
        paddingHorizontal: 18,
        borderRadius: RADIUS.chip,
        backgroundColor: C.pine,
      }}
    >
      <Text
        style={[TYPE.mono, { fontSize: 30, letterSpacing: 10, color: C.cream }]}
      >
        {code}
      </Text>
    </View>
  ) : null;

const Summary = ({
  option,
  owner,
}: {
  option: ReturnType<typeof receiveOption>;
  owner: boolean;
}) => (
  <Text style={[TYPE.body, { color: C.inkSoft }]}>
    {option ? option.body : null}
    {!option && owner ? "Pick how the crew hands over your totes." : null}
    {option || owner ? null : "The person who booked hasn’t picked yet."}
  </Text>
);

const DropPhoto = ({ orderId }: { orderId: string }) => {
  const [headers, setHeaders] = useState<Record<string, string>>();
  useEffect(() => {
    void authHeaders().then(setHeaders);
  }, []);
  if (!headers) {
    return null;
  }
  return (
    <Image
      source={{
        uri: api.orders[":id"].dropoff.photo
          .$url({ param: { id: orderId } })
          .toString(),
        headers,
      }}
      contentFit="cover"
      accessibilityLabel="Where the crew left your totes"
      style={{
        aspectRatio: 16 / 10,
        borderRadius: RADIUS.card,
        backgroundColor: C.creamBg,
      }}
    />
  );
};

const useReceiving = (orderId: string) => {
  const [receiving, setReceiving] = useState<Receiving | null>(null);

  const load = useCallback(async () => {
    if (!orderId) {
      return;
    }
    const reply = await settle(
      api.orders[":id"].receiving.$get({ param: { id: orderId } })
    );
    if (reply.ok) {
      setReceiving(readBody(reply.body));
    }
  }, [orderId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  // While the crew is on the way, check now and then so the scan button shows on arrival.
  const live = Boolean(receiving?.enRouteAt && !receiving.droppedAt);
  useEffect(() => {
    if (!live) {
      return;
    }
    const timer = setInterval(() => {
      void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [live, load]);

  return [receiving, setReceiving] as const;
};

export const ReceivingCard = () => {
  const { order, move } = useMove();
  const orderId = order?.id ?? "";
  const owner = move?.role === "owner";
  const open = order?.status === "booked" || order?.status === "delivered";
  const [receiving, setReceiving] = useReceiving(orderId);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pass, setPass] = useState("");
  const photo = Boolean(receiving?.droppedAt && receiving.hasProofPhoto);

  if (!(receiving && open)) {
    return null;
  }
  const option = receiveOption(receiving.method);
  const locked = Boolean(receiving.arrivedAt);

  const apply = async (
    request: Parameters<typeof settle>[0],
    fallback: string
  ) => {
    setBusy(true);
    setError("");
    const reply = await settle(request);
    setBusy(false);
    if (!reply.ok) {
      haptic.error();
      setError(failure(reply, fallback));
      return false;
    }
    haptic.success();
    setReceiving(readBody(reply.body));
    return true;
  };

  const choose = async (method: ReceiveMethod) => {
    const saved = await apply(
      api.orders[":id"].receiving.$put({
        param: { id: orderId },
        json: { method },
      }),
      "Couldn't save that."
    );
    if (saved) {
      setPicking(false);
    }
  };

  const checkPass = async (raw: string) => {
    if (!isDoorPass(raw)) {
      haptic.error();
      setError(
        "That isn’t the crew’s code. Scan the code on their phone first."
      );
      return;
    }
    const ok = await apply(
      api.orders[":id"].receiving.scan.$post({
        param: { id: orderId },
        json: { pass: raw },
      }),
      "Couldn't check that code."
    );
    if (ok) {
      setPass(raw);
    }
  };

  const scanTote = (raw: string) =>
    apply(
      api.orders[":id"].receiving.scan.$post({
        param: { id: orderId },
        json: { pass, code: raw },
      }),
      "Couldn't receive with that tote."
    );

  const title = cardTitle(receiving);

  return (
    <WhiteCard style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon name={iconFor(option)} size={17} color={C.coralText} />
        <Text style={[TYPE.cardTitle, { flex: 1 }]}>{title}</Text>
      </View>

      {picking ? null : <Summary option={option} owner={owner} />}

      <CodeBadge code={shownCode(receiving)} />

      {awaitingScan(receiving) ? (
        <ScanToReceive
          busy={busy}
          pass={pass}
          onPass={(raw) => {
            void checkPass(raw);
          }}
          onTote={(raw) => {
            void scanTote(raw);
          }}
        />
      ) : null}

      {photo ? <DropPhoto orderId={orderId} /> : null}

      {picking ? (
        <MethodPicker
          current={receiving.method}
          busy={busy}
          onPick={(method) => {
            void choose(method);
          }}
        />
      ) : null}

      {owner && !locked && !receiving.droppedAt ? (
        <Button
          label={changeLabel(picking, Boolean(option))}
          tone="secondary"
          compact
          testID="receive-change"
          onPress={() => setPicking(!picking)}
        />
      ) : null}
      <ErrorText>{error}</ErrorText>
    </WhiteCard>
  );
};
