// Move setup (prototype screens 3, 4 and 4b), owner only. Step 1: the people packing, each with
// an optional phone or email that gets a 7-day invite link to share. Step 2: rooms, with
// Donations always included. Step 3: how they receive the delivery, which tells the crew what
// to collect at the door. Saves through PUT /orders/:id/setup and PUT /orders/:id/receiving.
import type { ReceiveMethod, Receiving } from "@arkbins/api-client";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Share, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  Avatar,
  PAGE_PAD,
  RoundButton,
  WhiteCard,
} from "@/components/move/parts";
import { Button, Chip, ErrorText, Field, Hint } from "@/components/ui";
import { Icon, Pill, ToteIcon } from "@/components/vibrant/kit";
import { PressScale, haptic, useMotion } from "@/components/vibrant/motion";
import { useMove } from "@/contexts/move-context";
import { api } from "@/lib/api";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import { DONATIONS, MEMBER_PALETTE, ROOM_PRESETS, initials } from "@/lib/move";
import type { Member } from "@/lib/move";
import { RECEIVE_OPTIONS } from "@/lib/receiving";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C, RADIUS, TYPE } from "@/theme/tokens";

const QUICK_NAMES = ["Partner", "Roommate", "Child"] as const;
const OWNER_ID = "owner";

const newId = () => `m-${Math.random().toString(36).slice(2, 10)}`;

type Step = 1 | 2 | 3;
const STEPS = 3;

const StepBar = ({ step, onClose }: { step: Step; onClose: () => void }) => (
  <View style={{ paddingHorizontal: PAGE_PAD, gap: 12, paddingBottom: 10 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <RoundButton icon="xmark" label="Close setup" onPress={onClose} />
      <Text
        style={[
          TYPE.eyebrow,
          { flex: 1, color: C.sage, textAlign: "center", marginRight: 44 },
        ]}
      >
        Step {step} of {STEPS}
      </Text>
    </View>
    <View
      style={{
        height: 6,
        borderRadius: 3,
        backgroundColor: C.cream,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          width: `${Math.round((step / STEPS) * 100)}%`,
          height: 6,
          borderRadius: 3,
          backgroundColor: C.coralText,
        }}
      />
    </View>
  </View>
);

const PersonRow = ({
  member,
  owner,
  invited,
  onRemove,
  onShare,
}: {
  member: Member;
  owner: boolean;
  invited: boolean;
  onRemove?: () => void;
  onShare?: () => void;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 4,
    }}
  >
    <Avatar initials={member.initials} accent={member.accent} />
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: C.pine }}>
        {member.name}
      </Text>
      <Text
        numberOfLines={1}
        style={{ fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: C.sage }}
      >
        {member.contact || (owner ? "You" : "Label only")}
      </Text>
    </View>
    {owner ? <Pill label="Order owner" tone="pine" /> : null}
    {!owner && member.contact ? (
      <PressScale
        accessibilityLabel={`Share invite link with ${member.name}`}
        feedback="select"
        onPress={onShare}
        hitSlop={6}
      >
        <Pill label={invited ? "Share link" : "Invite"} tone="coralSoft" />
      </PressScale>
    ) : null}
    {owner ? null : (
      <PressScale
        accessibilityLabel={`Remove ${member.name}`}
        onPress={onRemove}
        hitSlop={8}
        feedback="select"
      >
        <Icon name="xmark.circle.fill" size={20} color="#B9C9C2" />
      </PressScale>
    )}
  </View>
);

const SetupScreen = () => {
  useStatusBarOnFocus("dark");
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const motion = useMotion();
  const { move, name, refresh } = useMove();
  const [step, setStep] = useState<Step>(1);
  const [receive, setReceive] = useState<ReceiveMethod | null>(null);
  const [members, setMembers] = useState<Member[]>(() => {
    if (move?.members.length) {
      return move.members;
    }
    const owner = name || "You";
    return [
      {
        id: OWNER_ID,
        name: owner,
        initials: initials(owner),
        accent: MEMBER_PALETTE[0],
      },
    ];
  });
  const [rooms, setRooms] = useState<string[]>(
    () => move?.rooms.filter((r) => r !== DONATIONS) ?? []
  );
  const [adding, setAdding] = useState(false);
  const [helperName, setHelperName] = useState("");
  const [contact, setContact] = useState("");
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState<Record<string, string>>({});

  const moveOrderId = move?.order.id;
  useEffect(() => {
    if (!moveOrderId) {
      return;
    }
    let active = true;
    void settle(
      api.orders[":id"].receiving.$get({ param: { id: moveOrderId } })
    ).then((reply) => {
      const saved = (reply.body as { receiving?: Receiving } | null)?.receiving;
      if (active && reply.ok && saved?.method) {
        setReceive(saved.method);
      }
      return null;
    });
    return () => {
      active = false;
    };
  }, [moveOrderId]);

  if (!move) {
    return null;
  }
  const orderId = move.order.id;
  const helperFor = (memberId: string) =>
    move.helpers?.find((h) => h.memberId === memberId && h.state !== "revoked");

  const share = async (member: Member) => {
    setError("");
    let url = links[member.id];
    if (!url) {
      const existing = helperFor(member.id);
      const reply = existing
        ? await settle(
            api.orders[":id"].helpers[":helperId"].link.$post({
              param: { id: orderId, helperId: existing.id },
            })
          )
        : await settle(
            api.orders[":id"].helpers.$post({
              param: { id: orderId },
              json: {
                name: member.name,
                contact: member.contact,
                memberId: member.id,
              },
            })
          );
      if (!(reply.ok && reply.body && "inviteUrl" in reply.body)) {
        haptic.error();
        setError(failure(reply, "Couldn't make an invite link."));
        return;
      }
      url = reply.body.inviteUrl;
      setLinks((l) => ({ ...l, [member.id]: url ?? "" }));
    }
    await Share.share({
      message: `Help me pack for my move on ArkBins: ${url}`,
    }).catch(() => null);
  };

  const addHelper = () => {
    const clean = helperName.trim();
    if (!clean) {
      setError("Add a name for this helper.");
      return;
    }
    haptic.select();
    setMembers((list) => [
      ...list,
      {
        id: newId(),
        name: clean.slice(0, 60),
        initials: initials(clean),
        accent: MEMBER_PALETTE[list.length % MEMBER_PALETTE.length] ?? C.pine,
        ...(contact.trim() ? { contact: contact.trim().slice(0, 254) } : {}),
      },
    ]);
    setHelperName("");
    setContact("");
    setAdding(false);
    setError("");
  };

  const removeHelper = (member: Member) => {
    const helper = helperFor(member.id);
    if (helper) {
      void settle(
        api.orders[":id"].helpers[":helperId"].$delete({
          param: { id: orderId, helperId: helper.id },
        })
      );
    }
    setMembers((list) => list.filter((m) => m.id !== member.id));
  };

  const toggleRoom = (room: string) => {
    haptic.select();
    setRooms((list) =>
      list.includes(room) ? list.filter((r) => r !== room) : [...list, room]
    );
  };

  const addCustom = () => {
    const room = custom.trim().slice(0, 100);
    if (room && !rooms.includes(room)) {
      setRooms((list) => [...list, room]);
    }
    setCustom("");
  };

  const finish = async () => {
    setBusy(true);
    setError("");
    const reply = await settle(
      api.orders[":id"].setup.$put({
        param: { id: orderId },
        json: { rooms: [...rooms, DONATIONS], members },
      })
    );
    const received =
      reply.ok && receive && move.order.status === "booked"
        ? await settle(
            api.orders[":id"].receiving.$put({
              param: { id: orderId },
              json: { method: receive },
            })
          )
        : null;
    setBusy(false);
    if (!reply.ok) {
      haptic.error();
      setError(failure(reply, "Couldn't save your setup."));
      return;
    }
    if (received && !received.ok) {
      haptic.error();
      setError(failure(received, "Couldn't save how you'll receive it."));
      return;
    }
    haptic.success();
    await refresh();
    router.back();
  };

  const presetsAndCustom = [
    ...ROOM_PRESETS,
    ...rooms.filter((r) => !(ROOM_PRESETS as readonly string[]).includes(r)),
  ];

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: C.creamBg,
        paddingTop: insets.top + 8,
      }}
    >
      <StepBar step={step} onClose={() => router.back()} />
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: PAGE_PAD,
          paddingBottom: insets.bottom + 120,
          gap: 16,
        }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {step === 1 ? (
          <Animated.View
            key="people"
            entering={motion.enter}
            style={{ gap: 16 }}
          >
            <View style={{ gap: 6 }}>
              <Text
                style={[TYPE.section, { fontSize: 28, lineHeight: 34 }]}
                accessibilityRole="header"
              >
                Who&apos;s packing?
              </Text>
              <Text style={[TYPE.body, { color: C.inkSoft }]}>
                Each bin shows who packed it. Add a phone or email to send
                someone an invite link.
              </Text>
            </View>
            <WhiteCard>
              {members.map((m, i) => (
                <PersonRow
                  key={m.id}
                  member={m}
                  owner={i === 0}
                  invited={Boolean(links[m.id] || helperFor(m.id))}
                  onRemove={() => removeHelper(m)}
                  onShare={() => {
                    void share(m);
                  }}
                />
              ))}
            </WhiteCard>
            {adding ? (
              <WhiteCard>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                >
                  {QUICK_NAMES.map((n) => (
                    <Chip
                      key={n}
                      label={n}
                      selected={helperName === n}
                      onPress={() => setHelperName(n)}
                    />
                  ))}
                </View>
                <Field
                  label="Name"
                  value={helperName}
                  onChangeText={setHelperName}
                  placeholder="Kim"
                  autoFocus
                  returnKeyType="next"
                />
                <Field
                  label="Phone or email (optional)"
                  value={contact}
                  onChangeText={setContact}
                  placeholder="For their invite link"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  returnKeyType="done"
                  onSubmitEditing={addHelper}
                />
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      label="Cancel"
                      tone="secondary"
                      compact
                      onPress={() => setAdding(false)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      label="Add"
                      tone="pine"
                      compact
                      onPress={addHelper}
                      testID="add-helper-save"
                    />
                  </View>
                </View>
              </WhiteCard>
            ) : (
              <Button
                label="Add a helper"
                tone="soft"
                icon={<Icon name="plus" size={14} color={C.pine} />}
                onPress={() => setAdding(true)}
                testID="add-helper"
              />
            )}
            <WhiteCard
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                backgroundColor: C.cream,
              }}
            >
              <Icon name="link" size={18} color={C.coralText} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    fontFamily: FONTS.bodyBold,
                    fontSize: 14,
                    color: C.pine,
                  }}
                >
                  Invite link
                </Text>
                <Text
                  style={{
                    fontFamily: FONTS.bodyMedium,
                    fontSize: 12.5,
                    color: C.inkSoft,
                  }}
                >
                  Tap Invite or Share link next to a helper to send their link.
                  Links last 7 days, and helpers never see your payment details.
                </Text>
              </View>
            </WhiteCard>
          </Animated.View>
        ) : null}
        {step === 3 ? (
          <Animated.View
            key="receive"
            entering={motion.enter}
            style={{ gap: 16 }}
          >
            <View style={{ gap: 6 }}>
              <Text
                style={[TYPE.section, { fontSize: 28, lineHeight: 34 }]}
                accessibilityRole="header"
              >
                How do you want to receive it?
              </Text>
              <Text style={[TYPE.body, { color: C.inkSoft }]}>
                The crew sees your choice when they get to your door. You can
                change it until they arrive.
              </Text>
            </View>
            {RECEIVE_OPTIONS.map((option) => {
              const selected = receive === option.method;
              return (
                <PressScale
                  key={option.method}
                  testID={`receive-${option.method}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={option.title}
                  accessibilityHint={option.body}
                  feedback="select"
                  onPress={() => setReceive(option.method)}
                >
                  <WhiteCard
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 14,
                      borderWidth: 2,
                      borderColor: selected ? C.pine : "transparent",
                    }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: selected ? C.pine : C.creamBg,
                      }}
                    >
                      <Icon
                        name={option.icon}
                        size={19}
                        color={selected ? C.cream : C.pine}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text
                        style={{
                          fontFamily: FONTS.bodyBold,
                          fontSize: 16,
                          color: C.pine,
                        }}
                      >
                        {option.title}
                      </Text>
                      <Text
                        style={{
                          fontFamily: FONTS.bodyMedium,
                          fontSize: 13,
                          lineHeight: 18,
                          color: C.inkSoft,
                        }}
                      >
                        {option.body}
                      </Text>
                    </View>
                    <Icon
                      name={selected ? "checkmark.circle.fill" : "circle"}
                      size={22}
                      color={selected ? C.pine : "#B9C9C2"}
                    />
                  </WhiteCard>
                </PressScale>
              );
            })}
            {receive ? null : <Hint>Pick one to finish.</Hint>}
          </Animated.View>
        ) : null}
        {step === 2 ? (
          <Animated.View
            key="rooms"
            entering={motion.enter}
            style={{ gap: 16 }}
          >
            <View style={{ gap: 6 }}>
              <Text
                style={[TYPE.section, { fontSize: 28, lineHeight: 34 }]}
                accessibilityRole="header"
              >
                Which rooms?
              </Text>
              <Text style={[TYPE.body, { color: C.inkSoft }]}>
                Bins are grouped by room, so unpacking starts in the right
                place.
              </Text>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {presetsAndCustom.map((room) => (
                <Chip
                  key={room}
                  label={room}
                  selected={rooms.includes(room)}
                  onPress={() => toggleRoom(room)}
                />
              ))}
            </View>
            <View
              style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}
            >
              <View style={{ flex: 1 }}>
                <Field
                  label="Custom room"
                  value={custom}
                  onChangeText={setCustom}
                  placeholder="Playroom, Attic…"
                  returnKeyType="done"
                  onSubmitEditing={addCustom}
                />
              </View>
              <View style={{ marginBottom: 6 }}>
                <Button
                  label="Add"
                  tone="soft"
                  compact
                  onPress={addCustom}
                  disabled={!custom.trim()}
                />
              </View>
            </View>
            <Text style={[TYPE.cardTitle, { marginTop: 4 }]}>
              Selected rooms
            </Text>
            <WhiteCard style={{ gap: 0, paddingVertical: 6 }}>
              {rooms.map((room) => (
                <View
                  key={room}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingVertical: 10,
                    borderBottomWidth: 1,
                    borderBottomColor: "#F1E6D2",
                  }}
                >
                  <ToteIcon size={26} lid={C.yellowLid} />
                  <Text
                    style={{
                      flex: 1,
                      fontFamily: FONTS.bodyBold,
                      fontSize: 15,
                      color: C.pine,
                    }}
                  >
                    {room}
                  </Text>
                  <PressScale
                    accessibilityLabel={`Remove ${room}`}
                    onPress={() => toggleRoom(room)}
                    hitSlop={8}
                  >
                    <Icon name="xmark.circle.fill" size={20} color="#B9C9C2" />
                  </PressScale>
                </View>
              ))}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingVertical: 10,
                }}
              >
                <ToteIcon size={26} />
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: FONTS.bodyBold,
                      fontSize: 15,
                      color: C.pine,
                    }}
                  >
                    {DONATIONS}
                  </Text>
                  <Text
                    style={{
                      fontFamily: FONTS.bodyMedium,
                      fontSize: 12,
                      color: C.sage,
                    }}
                  >
                    Always included · red-lid tote
                  </Text>
                </View>
                <Pill label="Included" tone="red" />
              </View>
            </WhiteCard>
            {rooms.length === 0 ? (
              <Hint>Pick at least one room to continue.</Hint>
            ) : null}
          </Animated.View>
        ) : null}
        <ErrorText>{error}</ErrorText>
      </ScrollView>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: PAGE_PAD,
          paddingTop: 12,
          paddingBottom: insets.bottom + 12,
          backgroundColor: C.creamBg,
          borderTopWidth: 1,
          borderTopColor: C.creamBorder,
          flexDirection: "row",
          gap: 10,
        }}
      >
        {step > 1 ? (
          <View style={{ flex: 1 }}>
            <Button
              label="Back"
              tone="secondary"
              onPress={() => setStep(step === 3 ? 2 : 1)}
            />
          </View>
        ) : null}
        <View style={{ flex: 2, borderRadius: RADIUS.pill }}>
          {step === 1 ? (
            <Button
              label="Next: rooms"
              onPress={() => setStep(2)}
              testID="setup-next"
            />
          ) : null}
          {step === 2 ? (
            <Button
              label="Next: receiving"
              disabled={rooms.length === 0}
              onPress={() => setStep(3)}
              testID="setup-next-receive"
            />
          ) : null}
          {step === 3 ? (
            <Button
              label="Finish setup"
              busy={busy}
              disabled={!receive}
              onPress={() => {
                void finish();
              }}
              testID="setup-finish"
            />
          ) : null}
        </View>
      </View>
    </View>
  );
};

export default SetupScreen;
