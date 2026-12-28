// One bin on the customer's move (prototype screen 7): its big code, room, photos and items,
// who packed it, and a composer to type, say or photograph what goes in. Every save sends the
// bin's last updatedAt, so two packers on one bin never overwrite each other.
import type { Bin, Move } from "@arkbins/api-client";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import {
  ActionSheetIOS,
  Alert,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar, PAGE_PAD, WhiteCard, binTone } from "@/components/move/parts";
import {
  CarePill,
  ItemSheet,
  MediaViewer,
  PhotoSheet,
  PickSheet,
  TalkSheet,
} from "@/components/move/sheets";
import { Button, ErrorText, Loading, Notice } from "@/components/ui";
import { Icon, Pill, ToteIcon } from "@/components/vibrant/kit";
import { PressScale, haptic } from "@/components/vibrant/motion";
import { useMove } from "@/contexts/move-context";
import { api } from "@/lib/api";
import {
  deletePhoto,
  photoUrl,
  pickPhoto,
  uploadPhoto,
  useBinPhotos,
} from "@/lib/bin-photos";
import type { BinPhoto } from "@/lib/bin-photos";
import { FONTS } from "@/lib/fonts";
import { failure, settle } from "@/lib/http";
import {
  DONATIONS,
  NO_ROOM,
  ROOM_PRESETS,
  itemCount,
  mergeItems,
  parseSpoken,
} from "@/lib/move";
import type { BinItem, ParsedItem } from "@/lib/move";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C, RADIUS, TYPE } from "@/theme/tokens";

type BinPatch = Partial<
  Pick<Bin, "room" | "assigneeId" | "status" | "items" | "label">
>;

const newItemId = () =>
  `i-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const STATUS_TEXT: Record<Bin["status"], string> = {
  empty: "Empty",
  packing: "Packing",
  packed: "Packed",
  unpacked: "Unpacked",
};

const SourceThumb = ({
  item,
  uri,
  headers,
}: {
  item: BinItem;
  uri: string | null;
  headers: Record<string, string>;
}) => {
  if (uri) {
    return (
      <Image
        source={{ uri, headers }}
        contentFit="cover"
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          backgroundColor: C.cream,
        }}
      />
    );
  }
  const icon = item.source === "spoken" ? "mic.fill" : "text.cursor";
  return (
    <View
      style={{
        width: 44,
        height: 44,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: C.cream,
      }}
    >
      <Icon name={icon} size={16} color={C.sage} />
    </View>
  );
};

const MoreButton = ({ onPress }: { onPress: () => void }) => (
  <PressScale
    accessibilityLabel="More for this bin"
    onPress={onPress}
    hitSlop={8}
    style={{ paddingHorizontal: 6 }}
  >
    <Icon name="ellipsis.circle" size={22} color={C.pine} />
  </PressScale>
);

const BinHero = ({
  bin,
  photos,
  uriFor,
  headers,
  canAddPhoto,
  onRoom,
  onOpenPhoto,
  onAddPhoto,
}: {
  bin: Bin;
  photos: BinPhoto[];
  uriFor: (photoId: string) => string;
  headers: Record<string, string>;
  canAddPhoto: boolean;
  onRoom: () => void;
  onOpenPhoto: (index: number) => void;
  onAddPhoto: () => void;
}) => {
  const room = bin.room ?? NO_ROOM;
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={{ flex: 1, gap: 8 }}>
          <Text
            style={[TYPE.mono, { fontSize: 38, lineHeight: 44, color: C.pine }]}
            accessibilityRole="header"
          >
            {bin.code}
          </Text>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <PressScale
              accessibilityLabel={`Room: ${room}. Change`}
              onPress={onRoom}
              feedback="select"
            >
              <Pill
                label={room}
                tone={bin.kind === "donation" ? "red" : "yellow"}
                leading={<Icon name="chevron.down" size={9} color={C.pine} />}
              />
            </PressScale>
            <Pill
              label={STATUS_TEXT[bin.status]}
              tone={bin.status === "packed" ? "pine" : "neutral"}
            />
          </View>
        </View>
        <View
          style={{
            width: 96,
            height: 96,
            borderRadius: 24,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: C.cream,
          }}
        >
          <ToteIcon size={78} lid={binTone(bin).lid} />
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -PAGE_PAD }}
        contentContainerStyle={{ paddingHorizontal: PAGE_PAD, gap: 10 }}
      >
        {photos.map((p, i) => (
          <PressScale
            key={p.id}
            accessibilityLabel={`Photo ${i + 1}`}
            onPress={() => onOpenPhoto(i)}
          >
            <Image
              source={{ uri: uriFor(p.id), headers }}
              contentFit="cover"
              style={{
                width: 96,
                height: 96,
                borderRadius: 16,
                backgroundColor: C.cream,
              }}
            />
          </PressScale>
        ))}
        {canAddPhoto ? (
          <PressScale
            accessibilityLabel="Add photo"
            onPress={onAddPhoto}
            testID="bin-add-photo"
            style={{
              width: 96,
              height: 96,
              borderRadius: 16,
              borderWidth: 1.5,
              borderStyle: "dashed",
              borderColor: C.creamBorder,
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <Icon name="camera.fill" size={18} color={C.coralText} />
            <Text
              style={{
                fontFamily: FONTS.bodyBold,
                fontSize: 11.5,
                color: C.pine,
              }}
            >
              Add photo
            </Text>
          </PressScale>
        ) : null}
      </ScrollView>
    </>
  );
};

const ROW_PILLS = {
  alignItems: "center",
  alignSelf: "center",
  flexDirection: "row",
  gap: 6,
} as const;

const COMPOSER_BUTTON = {
  width: 44,
  height: 44,
  borderRadius: 22,
  alignItems: "center",
  justifyContent: "center",
} as const;

const Composer = ({
  draft,
  onDraft,
  bottom,
  onPhoto,
  onSend,
  onTalk,
}: {
  draft: string;
  onDraft: (text: string) => void;
  bottom: number;
  onPhoto: () => void;
  onSend: () => void;
  onTalk: () => void;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 10,
      paddingBottom: bottom + 10,
      backgroundColor: C.creamBg,
      borderTopWidth: 1,
      borderTopColor: C.creamBorder,
    }}
  >
    <PressScale
      accessibilityLabel="Add items from a photo"
      onPress={onPhoto}
      style={{
        ...COMPOSER_BUTTON,
        backgroundColor: C.white,
        borderWidth: 1,
        borderColor: C.creamBorder,
      }}
    >
      <Icon name="camera.fill" size={17} color={C.pine} />
    </PressScale>
    <TextInput
      value={draft}
      onChangeText={onDraft}
      placeholder="Add items"
      placeholderTextColor="#8FA79D"
      returnKeyType="done"
      onSubmitEditing={onSend}
      accessibilityLabel="Add items, separated by commas"
      testID="bin-add-items"
      style={{
        flex: 1,
        height: 44,
        paddingHorizontal: 16,
        borderRadius: RADIUS.pill,
        backgroundColor: C.white,
        borderWidth: 1,
        borderColor: C.creamBorder,
        fontFamily: FONTS.bodyMedium,
        fontSize: 15,
        color: C.pine,
      }}
    />
    {draft.trim() ? (
      <PressScale
        accessibilityLabel="Add"
        onPress={onSend}
        testID="bin-add-go"
        style={{ ...COMPOSER_BUTTON, backgroundColor: C.pine }}
      >
        <Icon name="arrow.up" size={17} color={C.cream} />
      </PressScale>
    ) : (
      <PressScale
        accessibilityLabel="Say what is going in"
        onPress={onTalk}
        testID="bin-talk"
        style={{ ...COMPOSER_BUTTON, backgroundColor: C.coralText }}
      >
        <Icon name="mic.fill" size={17} color={C.white} />
      </PressScale>
    )}
  </View>
);

const BinDetail = ({
  code,
  move,
  bin,
  orderId,
}: {
  code: string;
  move: Move;
  bin: Bin;
  orderId: string;
}) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { putBin } = useMove();
  const { photos, setPhotos, headers, unavailable } = useBinPhotos(
    orderId,
    code
  );
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<
    "talk" | "photo" | "room" | "packer" | "move" | null
  >(null);
  const [openItem, setOpenItem] = useState<BinItem | null>(null);
  const [moving, setMoving] = useState<BinItem | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);
  const [fresh, setFresh] = useState<{
    photo: BinPhoto | null;
    uri: string | null;
  }>({ photo: null, uri: null });

  const canRemove = move.role !== "helper";
  const packer = move.members.find((m) => m.id === bin.assigneeId);
  const uriFor = (photoId: string) => photoUrl(orderId, photoId);
  const thumbFor = (item: BinItem) =>
    item.photoId && photos.some((p) => p.id === item.photoId)
      ? uriFor(item.photoId)
      : null;

  const save = async (patch: BinPatch, target: Bin = bin) => {
    setBusy(true);
    setError("");
    const reply = await settle(
      api.orders[":id"].bins[":code"].$patch({
        param: { id: orderId, code: target.code },
        json: { ...patch, expectedUpdatedAt: target.updatedAt },
      })
    );
    setBusy(false);
    if (reply.ok && reply.body && "code" in reply.body) {
      putBin(reply.body);
      return reply.body;
    }
    haptic.error();
    if (
      reply.status === 409 &&
      reply.body &&
      "bin" in reply.body &&
      reply.body.bin
    ) {
      putBin(reply.body.bin);
      setError(
        "Someone else just changed this bin. You're seeing the latest now; try again."
      );
    } else {
      setError(failure(reply, "Couldn't save this bin."));
    }
    return null;
  };

  const withStatus = (items: BinItem[]): BinPatch => ({
    items,
    ...(bin.status === "empty" && items.length > 0
      ? { status: "packing" as const }
      : {}),
  });

  const addItems = async (
    added: (ParsedItem & { source: BinItem["source"]; photoId?: string })[]
  ) => {
    if (added.length === 0) {
      return false;
    }
    const saved = await save(
      withStatus(mergeItems(bin.items, added, newItemId))
    );
    if (saved) {
      haptic.success();
    }
    return Boolean(saved);
  };

  const addTyped = async () => {
    const parsed = parseSpoken(draft);
    if (
      await addItems(parsed.map((p) => ({ ...p, source: "typed" as const })))
    ) {
      setDraft("");
    }
  };

  const takePhoto = async (from: "camera" | "library") => {
    const picked = await pickPhoto(from);
    if ("error" in picked) {
      setError(picked.error ?? "");
      return;
    }
    if (!("asset" in picked) || !picked.asset) {
      return;
    }
    setFresh({ photo: null, uri: picked.asset.uri });
    setSheet("photo");
    const uploaded = await uploadPhoto(orderId, code, picked.asset);
    if ("error" in uploaded) {
      setSheet(null);
      haptic.error();
      setError(uploaded.error);
      return;
    }
    setPhotos((list) => [...list, uploaded.photo]);
    setFresh({ photo: uploaded.photo, uri: uriFor(uploaded.photo.id) });
  };

  const choosePhoto = () => {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: ["Take photo", "Choose from library", "Cancel"],
        cancelButtonIndex: 2,
      },
      (i) => {
        if (i === 0 || i === 1) {
          void takePhoto(i === 0 ? "camera" : "library");
        }
      }
    );
  };

  const removeBin = () => {
    Alert.alert(
      `Remove ${bin.code}?`,
      "Its items and photos come off this move.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            const reply = await settle(
              api.orders[":id"].bins[":code"].$delete({
                param: { id: orderId, code },
              })
            );
            if (!reply.ok) {
              setError(failure(reply, "Couldn't remove this bin."));
              return;
            }
            haptic.success();
            router.back();
          },
        },
      ]
    );
  };

  const more = () => {
    const packed = bin.status === "packed";
    const options = [
      packed ? "Mark as still packing" : "Mark packed",
      "Change room",
      "Who packed it",
      ...(canRemove ? ["Remove from move"] : []),
      "Cancel",
    ];
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options,
        cancelButtonIndex: options.length - 1,
        destructiveButtonIndex: canRemove ? 3 : undefined,
      },
      (i) => {
        if (i === 0) {
          void save({ status: packed ? "packing" : "packed" });
        } else if (i === 1) {
          setSheet("room");
        } else if (i === 2) {
          setSheet("packer");
        } else if (i === 3 && canRemove) {
          removeBin();
        }
      }
    );
  };

  const removePhoto = async (photo: BinPhoto) => {
    const reply = await deletePhoto(orderId, photo.id);
    if (!reply.ok) {
      setError(failure(reply, "Couldn't delete the photo."));
      return;
    }
    setPhotos((list) => list.filter((p) => p.id !== photo.id));
    setViewer(null);
  };

  const moveItem = async (targetCode: string) => {
    const item = moving;
    const target = move.bins.find((b) => b.code === targetCode);
    setSheet(null);
    if (!(item && target)) {
      return;
    }
    const into = await save(
      {
        items: mergeItems(target.items, [item], newItemId),
        ...(target.status === "empty" ? { status: "packing" as const } : {}),
      },
      target
    );
    if (!into) {
      return;
    }
    const out = await save({
      items: bin.items.filter((i) => i.id !== item.id),
    });
    if (!out) {
      setError(
        `It was added to ${target.code} but is still in this bin too. Remove it here to finish.`
      );
      return;
    }
    setMoving(null);
    setOpenItem(null);
  };

  const rooms = [
    ...new Set([...move.rooms.filter((r) => r !== DONATIONS), ...ROOM_PRESETS]),
  ];
  const roomOptions =
    bin.kind === "donation"
      ? [{ key: DONATIONS, label: DONATIONS }]
      : rooms.map((r) => ({ key: r, label: r }));
  const packedText = packer ? `Packed by ${packer.name}` : "Nobody picked yet";
  const n = itemCount(bin);

  return (
    <>
      <Stack.Screen
        options={{
          title: "",
          // oxlint-disable-next-line react/no-unstable-nested-components -- the header takes a render function; MoreButton is defined at the top level.
          headerRight: () => <MoreButton onPress={more} />,
        }}
      />
      <View style={{ flex: 1, backgroundColor: C.creamBg }}>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{
            padding: PAGE_PAD,
            paddingTop: 4,
            gap: 16,
            paddingBottom: 140,
          }}
        >
          <BinHero
            bin={bin}
            photos={photos}
            uriFor={uriFor}
            headers={headers}
            canAddPhoto={!unavailable}
            onRoom={() => setSheet("room")}
            onOpenPhoto={setViewer}
            onAddPhoto={choosePhoto}
          />

          <ErrorText>{error}</ErrorText>

          <View
            style={{
              flexDirection: "row",
              alignItems: "baseline",
              justifyContent: "space-between",
            }}
          >
            <Text style={[TYPE.cardTitle, { fontSize: 19 }]}>
              What&apos;s inside
            </Text>
            <Text
              style={{
                fontFamily: FONTS.bodyBold,
                fontSize: 13,
                color: C.sage,
              }}
            >
              {n === 1 ? "1 item" : `${n} items`}
            </Text>
          </View>
          {bin.items.length === 0 ? (
            <WhiteCard style={{ alignItems: "center", paddingVertical: 24 }}>
              <Text
                style={{
                  fontFamily: FONTS.bodyMedium,
                  fontSize: 14,
                  color: C.sage,
                  textAlign: "center",
                }}
              >
                Nothing yet. Type, talk or snap a photo below.
              </Text>
            </WhiteCard>
          ) : (
            <WhiteCard style={{ gap: 0, paddingVertical: 4 }}>
              {bin.items.map((item, i) => (
                <PressScale
                  key={item.id}
                  feedback="select"
                  accessibilityLabel={`${item.name}, ${item.quantity}`}
                  onPress={() => setOpenItem(item)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingVertical: 10,
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: "#F1E6D2",
                  }}
                >
                  <SourceThumb
                    item={item}
                    uri={thumbFor(item)}
                    headers={headers}
                  />
                  <Text
                    style={{
                      flex: 1,
                      fontFamily: FONTS.bodyBold,
                      fontSize: 15,
                      color: C.pine,
                    }}
                  >
                    {item.name}
                  </Text>
                  <View style={ROW_PILLS}>
                    <CarePill care={item.care} />
                    <Pill label={`×${item.quantity}`} tone="neutral" mono />
                  </View>
                </PressScale>
              ))}
            </WhiteCard>
          )}

          <PressScale
            accessibilityLabel={`${packedText}. Change`}
            onPress={() => setSheet("packer")}
            feedback="select"
          >
            <WhiteCard
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              {packer ? (
                <Avatar
                  initials={packer.initials}
                  accent={packer.accent}
                  size={36}
                />
              ) : (
                <Icon
                  name="person.crop.circle.badge.plus"
                  size={24}
                  color={C.sage}
                />
              )}
              <Text
                style={{
                  flex: 1,
                  fontFamily: FONTS.bodyBold,
                  fontSize: 14.5,
                  color: C.pine,
                }}
              >
                {packedText}
              </Text>
              <Icon name="chevron.right" size={12} color={C.sage} />
            </WhiteCard>
          </PressScale>

          {bin.status === "packed" ? null : (
            <Button
              label="Mark packed"
              tone="pine"
              busy={busy}
              onPress={() => {
                void save({ status: "packed" });
              }}
              disabled={bin.items.length === 0}
              testID="bin-mark-packed"
            />
          )}
        </ScrollView>

        <Composer
          draft={draft}
          onDraft={setDraft}
          bottom={insets.bottom}
          onPhoto={choosePhoto}
          onSend={() => {
            void addTyped();
          }}
          onTalk={() => setSheet("talk")}
        />
      </View>

      <TalkSheet
        visible={sheet === "talk"}
        busy={busy}
        onClose={() => setSheet(null)}
        onAdd={(items) => {
          void addItems(
            items.map((p) => ({ ...p, source: "spoken" as const }))
          ).then((ok) => ok && setSheet(null));
        }}
      />
      <PhotoSheet
        visible={sheet === "photo"}
        busy={busy}
        photo={fresh.photo}
        uri={fresh.uri}
        headers={headers}
        onClose={() => setSheet(null)}
        onRetake={() => {
          setSheet(null);
          choosePhoto();
        }}
        onAdd={(items, photoId) => {
          void addItems(
            items.map((p) => ({ ...p, source: "photo" as const, photoId }))
          ).then((ok) => ok && setSheet(null));
        }}
      />
      <ItemSheet
        item={sheet === null ? openItem : null}
        code={bin.code}
        packer={packer?.name ?? "Nobody yet"}
        photoUri={openItem ? thumbFor(openItem) : null}
        headers={headers}
        busy={busy}
        onClose={() => setOpenItem(null)}
        onSave={(next) => {
          void save({
            items: bin.items.map((i) => (i.id === next.id ? next : i)),
          }).then((ok) => ok && setOpenItem(null));
        }}
        onRemove={(gone) => {
          void save({ items: bin.items.filter((i) => i.id !== gone.id) }).then(
            (ok) => ok && setOpenItem(null)
          );
        }}
        onMove={(item) => {
          setMoving(item);
          setSheet("move");
        }}
      />
      <PickSheet
        visible={sheet === "move"}
        title={moving ? `Move ${moving.name}` : "Move item"}
        value={null}
        empty="This is the only bin on your move so far. Scan another bin, then move items into it."
        options={move.bins
          .filter((b) => b.code !== bin.code)
          .map((b) => ({
            key: b.code,
            label: b.code,
            detail: `${b.room ?? NO_ROOM} · ${itemCount(b)} items`,
          }))}
        onPick={(target) => {
          void moveItem(target);
        }}
        onClose={() => {
          setSheet(null);
          setMoving(null);
        }}
      />
      <PickSheet
        visible={sheet === "room"}
        title="Which room?"
        value={bin.room}
        options={roomOptions}
        onPick={(room) => {
          setSheet(null);
          void save({ room });
        }}
        onClose={() => setSheet(null)}
      />
      <PickSheet
        visible={sheet === "packer"}
        title="Who packed it?"
        value={bin.assigneeId}
        options={move.members.map((m) => ({ key: m.id, label: m.name }))}
        onPick={(assigneeId) => {
          setSheet(null);
          void save({ assigneeId });
        }}
        onClose={() => setSheet(null)}
      />
      <MediaViewer
        photos={photos}
        index={viewer}
        uriFor={uriFor}
        headers={headers}
        itemsFor={(photoId) => bin.items.filter((i) => i.photoId === photoId)}
        onIndex={setViewer}
        onClose={() => setViewer(null)}
        onDelete={(photo) => {
          void removePhoto(photo);
        }}
      />
    </>
  );
};

const BinScreen = () => {
  useStatusBarOnFocus("dark");
  const { code = "" } = useLocalSearchParams<{ code: string }>();
  const { move } = useMove();
  if (!move) {
    return <Loading label="Loading this bin" />;
  }
  const bin = move.bins.find((b) => b.code === code);
  if (!bin) {
    return (
      <View style={{ flex: 1, padding: PAGE_PAD, backgroundColor: C.creamBg }}>
        <Notice tone="coral">{`${code} isn't on this move. Scan it from the Scan tab to add it.`}</Notice>
      </View>
    );
  }
  return (
    <BinDetail
      key={code}
      code={code}
      move={move}
      bin={bin}
      orderId={move.order.id}
    />
  );
};

export default BinScreen;
