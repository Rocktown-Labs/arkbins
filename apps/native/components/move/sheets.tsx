// Sheets over the bin screen: an item (7a), the photo viewer (7b), talking items in (8),
// items from a photo (9), and small pickers for room, packer and "move to another bin".
// Talking uses the keyboard's own dictation mic: the app parses what it hears into items.
import { Image } from "expo-image";
import type { ReactNode } from "react";
import { useState } from "react";
import { Modal, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PAGE_PAD, RoundButton, WhiteCard } from "@/components/move/parts";
import { Button, Field, Hint, Stepper, Toggle } from "@/components/ui";
import { Icon, Pill } from "@/components/vibrant/kit";
import { PressScale, haptic } from "@/components/vibrant/motion";
import type { BinPhoto } from "@/lib/bin-photos";
import { FONTS } from "@/lib/fonts";
import { parseSpoken } from "@/lib/move";
import type { BinItem, ParsedItem } from "@/lib/move";
import { useLightStatusBarWhileOpen } from "@/lib/status-bar";
import { C, RADIUS, TYPE } from "@/theme/tokens";

export const Sheet = ({
  visible,
  onClose,
  title,
  children,
  footer,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) => {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, backgroundColor: C.creamBg }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            padding: PAGE_PAD,
            paddingBottom: 8,
          }}
        >
          <Text
            style={[TYPE.section, { flex: 1, fontSize: 24, lineHeight: 30 }]}
            accessibilityRole="header"
          >
            {title}
          </Text>
          <RoundButton icon="xmark" label="Close" onPress={onClose} />
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{
            paddingHorizontal: PAGE_PAD,
            paddingBottom: 24,
            gap: 14,
          }}
        >
          {children}
        </ScrollView>
        {footer ? (
          <View
            style={{
              flexDirection: "row",
              gap: 10,
              paddingHorizontal: PAGE_PAD,
              paddingTop: 12,
              paddingBottom: Math.max(insets.bottom, 12) + 4,
              borderTopWidth: 1,
              borderTopColor: C.creamBorder,
            }}
          >
            {footer}
          </View>
        ) : null}
      </View>
    </Modal>
  );
};

const careLabel = (care: BinItem["care"]) => {
  if (care === "fragile") {
    return "Fragile";
  }
  if (care === "sharp") {
    return "Sharp";
  }
  return null;
};

export const CarePill = ({ care }: { care: BinItem["care"] }) => {
  const label = careLabel(care);
  return label ? (
    <Pill label={label} tone={care === "sharp" ? "red" : "coralSoft"} />
  ) : null;
};

/** Ticked list of parsed items, shared by the talk and photo sheets. */
const PickList = ({
  items,
  picked,
  onToggle,
}: {
  items: ParsedItem[];
  picked: ReadonlySet<number>;
  onToggle: (i: number) => void;
}) => (
  <WhiteCard style={{ gap: 0, paddingVertical: 4 }}>
    {items.map((item, i) => {
      const on = picked.has(i);
      return (
        <PressScale
          // oxlint-disable-next-line react/no-array-index-key -- parsed items have no id yet.
          key={`${item.name}-${i}`}
          feedback="select"
          accessibilityRole="checkbox"
          accessibilityState={{ checked: on }}
          accessibilityLabel={`${item.quantity} ${item.name}`}
          onPress={() => onToggle(i)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 11,
          }}
        >
          <Icon
            name={on ? "checkmark.circle.fill" : "circle"}
            size={22}
            color={on ? C.pine : "#B9C9C2"}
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
          <CarePill care={item.care} />
          <Text style={[TYPE.mono, { fontSize: 13, color: C.sage }]}>
            ×{item.quantity}
          </Text>
        </PressScale>
      );
    })}
  </WhiteCard>
);

const useTicks = (count: number) => {
  const [off, setOff] = useState<Set<number>>(new Set());
  const picked = new Set(
    Array.from({ length: count }, (_, i) => i).filter((i) => !off.has(i))
  );
  const toggle = (i: number) => {
    haptic.select();
    setOff((s) => {
      const next = new Set(s);
      if (next.has(i)) {
        next.delete(i);
      } else {
        next.add(i);
      }
      return next;
    });
  };
  return { picked, handleToggle: toggle, reset: () => setOff(new Set()) };
};

// ---------------------------------------------------------------------------
// 8. Talk items in.
// ---------------------------------------------------------------------------
export const TalkSheet = ({
  visible,
  onClose,
  onAdd,
  busy,
}: {
  visible: boolean;
  onClose: () => void;
  onAdd: (items: ParsedItem[]) => void;
  busy: boolean;
}) => {
  const [text, setText] = useState("");
  const parsed = parseSpoken(text);
  const ticks = useTicks(parsed.length);
  const chosen = parsed.filter((_, i) => ticks.picked.has(i));
  const close = () => {
    setText("");
    ticks.reset();
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      onClose={close}
      title="Say what's going in"
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Button
              label="Keep talking"
              tone="secondary"
              onPress={() => setText((t) => (t.trim() ? `${t.trim()}, ` : t))}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label={
                chosen.length
                  ? `Add ${chosen.length} ${chosen.length === 1 ? "item" : "items"}`
                  : "Add items"
              }
              disabled={chosen.length === 0}
              busy={busy}
              onPress={() => {
                onAdd(chosen.map((i) => ({ ...i })));
                setText("");
                ticks.reset();
              }}
              testID="talk-add"
            />
          </View>
        </>
      }
    >
      <WhiteCard
        style={{
          backgroundColor: C.cream,
          flexDirection: "row",
          gap: 12,
          alignItems: "center",
        }}
      >
        <Icon name="mic.fill" size={20} color={C.coralText} />
        <Text
          style={{
            flex: 1,
            fontFamily: FONTS.bodyMedium,
            fontSize: 13.5,
            color: C.inkSoft,
          }}
        >
          Tap the mic on your keyboard and talk, like &ldquo;six plates, a
          couple of mugs and the bread knife&rdquo;. Each part becomes an item.
        </Text>
      </WhiteCard>
      <TextInput
        autoFocus
        multiline
        value={text}
        onChangeText={setText}
        placeholder="Listening for items…"
        placeholderTextColor="#8FA79D"
        accessibilityLabel="What's going in this bin"
        testID="talk-text"
        style={{
          minHeight: 110,
          padding: 14,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: C.creamBorder,
          backgroundColor: C.white,
          fontFamily: FONTS.bodyMedium,
          fontSize: 16,
          lineHeight: 22,
          color: C.pine,
          textAlignVertical: "top",
        }}
      />
      {parsed.length > 0 ? (
        <>
          <Text style={TYPE.cardTitle}>
            Heard {parsed.length === 1 ? "1 item" : `${parsed.length} items`}
          </Text>
          <PickList
            items={parsed}
            picked={ticks.picked}
            onToggle={ticks.handleToggle}
          />
          <Hint>
            Untick anything that isn&apos;t right. Sharp and fragile words are
            flagged for the crew.
          </Hint>
        </>
      ) : null}
    </Sheet>
  );
};

// ---------------------------------------------------------------------------
// 9. Items from a photo: the photo is saved on the bin; the items are typed or dictated.
// ---------------------------------------------------------------------------
export const PhotoSheet = ({
  visible,
  photo,
  headers,
  uri,
  onRetake,
  onClose,
  onAdd,
  busy,
}: {
  visible: boolean;
  photo: BinPhoto | null;
  headers: Record<string, string>;
  uri: string | null;
  onRetake: () => void;
  onClose: () => void;
  onAdd: (items: ParsedItem[], photoId: string) => void;
  busy: boolean;
}) => {
  const [text, setText] = useState("");
  const parsed = parseSpoken(text);
  const ticks = useTicks(parsed.length);
  const chosen = parsed.filter((_, i) => ticks.picked.has(i));
  const close = () => {
    setText("");
    ticks.reset();
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      onClose={close}
      title="From your photo"
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Button label="Retake" tone="secondary" onPress={onRetake} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label={
                chosen.length
                  ? `Add ${chosen.length} ${chosen.length === 1 ? "item" : "items"}`
                  : "Add items"
              }
              disabled={chosen.length === 0 || !photo}
              busy={busy}
              onPress={() => {
                if (photo) {
                  onAdd(chosen, photo.id);
                  setText("");
                  ticks.reset();
                }
              }}
              testID="photo-add"
            />
          </View>
        </>
      }
    >
      {uri ? (
        <Image
          source={{ uri, headers }}
          contentFit="cover"
          accessibilityLabel="Photo of this bin"
          style={{
            width: "100%",
            aspectRatio: 4 / 3,
            borderRadius: RADIUS.card,
            backgroundColor: C.cream,
          }}
        />
      ) : null}
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Pill
          label={photo ? "Saved to this bin" : "Uploading…"}
          tone={photo ? "sage" : "neutral"}
          dot={photo ? C.sage : C.creamBorder}
        />
      </View>
      <Field
        label="What's in the photo?"
        value={text}
        onChangeText={setText}
        placeholder="4 picture frames, lamp, fragile vase"
        multiline
        testID="photo-items"
      />
      {parsed.length > 0 ? (
        <PickList
          items={parsed}
          picked={ticks.picked}
          onToggle={ticks.handleToggle}
        />
      ) : null}
      <Hint>
        Each item you add links back to this photo, so anyone can see where it
        went.
      </Hint>
    </Sheet>
  );
};

// ---------------------------------------------------------------------------
// 7a. One item.
// ---------------------------------------------------------------------------
export const ItemSheet = ({
  item,
  code,
  packer,
  photoUri,
  headers,
  onClose,
  onSave,
  onRemove,
  onMove,
  busy,
}: {
  item: BinItem | null;
  code: string;
  packer: string;
  photoUri: string | null;
  headers: Record<string, string>;
  onClose: () => void;
  onSave: (item: BinItem) => void;
  onRemove: (item: BinItem) => void;
  onMove: (item: BinItem) => void;
  busy: boolean;
}) => {
  const [draft, setDraft] = useState<BinItem | null>(item);
  const [editing, setEditing] = useState(false);
  const [lastId, setLastId] = useState(item?.id);
  if (item?.id !== lastId) {
    setLastId(item?.id);
    setDraft(item);
    setEditing(false);
  }
  if (!(item && draft)) {
    return null;
  }
  const changed =
    draft.name.trim() !== item.name ||
    draft.quantity !== item.quantity ||
    draft.care !== item.care;
  const sourceText = {
    photo: "From a photo",
    spoken: "Said out loud",
    typed: "Typed",
  }[item.source ?? "typed"];
  const careValue = draft.care === "fragile";
  return (
    <Sheet
      visible
      onClose={onClose}
      title={item.name}
      footer={
        editing ? (
          <>
            <View style={{ flex: 1 }}>
              <Button
                label="Remove"
                tone="danger"
                onPress={() => onRemove(item)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label="Save"
                disabled={!(changed && draft.name.trim())}
                busy={busy}
                onPress={() => onSave({ ...draft, name: draft.name.trim() })}
                testID="item-save"
              />
            </View>
          </>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Button
                label="Change bin"
                tone="secondary"
                onPress={() => onMove(item)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label="Edit"
                tone="pine"
                onPress={() => setEditing(true)}
                testID="item-edit"
              />
            </View>
          </>
        )
      }
    >
      <View style={{ flexDirection: "row", gap: 8 }}>
        <CarePill care={item.care} />
        <Pill label={sourceText} tone="neutral" />
      </View>
      {photoUri ? (
        <Image
          source={{ uri: photoUri, headers }}
          contentFit="cover"
          accessibilityLabel={`Photo ${item.name} came from`}
          style={{
            width: "100%",
            aspectRatio: 4 / 3,
            borderRadius: RADIUS.card,
            backgroundColor: C.cream,
          }}
        />
      ) : null}
      {editing ? (
        <WhiteCard>
          <Field
            label="Name"
            value={draft.name}
            onChangeText={(name) => setDraft({ ...draft, name })}
            maxLength={100}
          />
          <Stepper
            label="How many"
            value={draft.quantity}
            min={1}
            max={999}
            onChange={(quantity) => setDraft({ ...draft, quantity })}
          />
          <Toggle
            label="Fragile"
            value={careValue}
            onChange={(on) => {
              const { care: _care, ...rest } = draft;
              setDraft(on ? { ...rest, care: "fragile" } : rest);
            }}
          />
        </WhiteCard>
      ) : (
        <WhiteCard style={{ gap: 0, paddingVertical: 4 }}>
          {[
            ["How many", String(item.quantity)],
            ["Bin", code],
            ["Packed by", packer],
          ].map(([label, value], i) => (
            <View
              key={label}
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                paddingVertical: 12,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: "#F1E6D2",
              }}
            >
              <Text
                style={{
                  fontFamily: FONTS.bodyMedium,
                  fontSize: 14.5,
                  color: C.sage,
                }}
              >
                {label}
              </Text>
              <Text
                style={{
                  fontFamily: FONTS.bodyBold,
                  fontSize: 14.5,
                  color: C.pine,
                }}
              >
                {value}
              </Text>
            </View>
          ))}
        </WhiteCard>
      )}
    </Sheet>
  );
};

// ---------------------------------------------------------------------------
// 7b. Full-screen photo viewer.
// ---------------------------------------------------------------------------
export const MediaViewer = ({
  photos,
  index,
  uriFor,
  headers,
  itemsFor,
  onIndex,
  onClose,
  onDelete,
}: {
  photos: BinPhoto[];
  index: number | null;
  uriFor: (photoId: string) => string;
  headers: Record<string, string>;
  itemsFor: (photoId: string) => BinItem[];
  onIndex: (i: number) => void;
  onClose: () => void;
  onDelete: (photo: BinPhoto) => void;
}) => {
  const insets = useSafeAreaInsets();
  const photo = index === null ? undefined : photos[index];
  useLightStatusBarWhileOpen(Boolean(photo));
  if (!photo || index === null) {
    return null;
  }
  const found = itemsFor(photo.id);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: C.blackTote,
          paddingTop: insets.top + 8,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingHorizontal: PAGE_PAD,
          }}
        >
          <RoundButton icon="xmark" label="Close" onPress={onClose} />
          <Text
            style={{
              flex: 1,
              textAlign: "center",
              fontFamily: FONTS.bodyBold,
              fontSize: 15,
              color: C.cream,
            }}
          >
            {index + 1} of {photos.length}
          </Text>
          {photo.canDelete ? (
            <RoundButton
              icon="trash"
              label="Delete photo"
              onPress={() => onDelete(photo)}
            />
          ) : (
            <View style={{ width: 44 }} />
          )}
        </View>
        <View style={{ flex: 1, justifyContent: "center" }}>
          <Image
            source={{ uri: uriFor(photo.id), headers }}
            contentFit="contain"
            accessibilityLabel={`Photo ${index + 1} of ${photos.length}`}
            style={{ width: "100%", height: "100%" }}
          />
        </View>
        <View
          style={{
            paddingHorizontal: PAGE_PAD,
            paddingBottom: insets.bottom + 12,
            gap: 12,
          }}
        >
          {found.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Text
                style={{
                  fontFamily: FONTS.bodyBold,
                  fontSize: 13,
                  color: "rgba(255,240,214,0.7)",
                }}
              >
                Found in this photo
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {found.map((item) => (
                  <Pill
                    key={item.id}
                    label={`${item.name} ×${item.quantity}`}
                    tone="glass"
                  />
                ))}
              </View>
            </View>
          ) : null}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {photos.map((p, i) => (
              <PressScale
                key={p.id}
                accessibilityLabel={`Show photo ${i + 1}`}
                onPress={() => onIndex(i)}
              >
                <Image
                  source={{ uri: uriFor(p.id), headers }}
                  contentFit="cover"
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 12,
                    borderWidth: 2,
                    borderColor: i === index ? C.yellowLid : "transparent",
                    backgroundColor: C.pine,
                  }}
                />
              </PressScale>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Pick one option: a room, a packer, or another bin.
// ---------------------------------------------------------------------------
export const PickSheet = ({
  visible,
  title,
  options,
  value,
  onPick,
  onClose,
  extra,
  empty,
}: {
  visible: boolean;
  title: string;
  options: readonly { key: string; label: string; detail?: string }[];
  value: string | null;
  onPick: (key: string) => void;
  onClose: () => void;
  extra?: ReactNode;
  empty?: string;
}) => (
  <Sheet visible={visible} onClose={onClose} title={title}>
    {options.length === 0 && empty ? (
      <Text
        style={{
          fontFamily: FONTS.body,
          fontSize: 15,
          lineHeight: 21,
          color: C.sage,
        }}
      >
        {empty}
      </Text>
    ) : null}
    <WhiteCard
      style={{
        gap: 0,
        paddingVertical: 4,
        display: options.length === 0 ? "none" : "flex",
      }}
    >
      {options.map((o, i) => (
        <PressScale
          key={o.key}
          feedback="select"
          accessibilityRole="radio"
          accessibilityState={{ selected: o.key === value }}
          accessibilityLabel={o.label}
          onPress={() => onPick(o.key)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 13,
            borderTopWidth: i === 0 ? 0 : 1,
            borderTopColor: "#F1E6D2",
          }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              style={{
                fontFamily: FONTS.bodyBold,
                fontSize: 15,
                color: C.pine,
              }}
            >
              {o.label}
            </Text>
            {o.detail ? (
              <Text
                style={{
                  fontFamily: FONTS.bodyMedium,
                  fontSize: 12.5,
                  color: C.sage,
                }}
              >
                {o.detail}
              </Text>
            ) : null}
          </View>
          {o.key === value ? (
            <Icon name="checkmark" size={16} color={C.coralText} />
          ) : null}
        </PressScale>
      ))}
    </WhiteCard>
    {extra}
  </Sheet>
);
