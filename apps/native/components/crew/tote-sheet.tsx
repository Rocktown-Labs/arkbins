// Pickup "View all": every tote on the order in one sheet, drawn as little totes (black body,
// yellow lid; donation bins get the red lid). A tick means it's back on the truck. Filter by
// still out, back or all, and type part of a sticker code to find one in a stack of 80.
import { useState } from "react";
import { FlatList, Modal, Text, TextInput, View } from "react-native";

import { Button, ProgressLine } from "@/components/ui";
import { Icon, Segments } from "@/components/vibrant/kit";
import { filterTiles } from "@/lib/crew";
import type { ToteTile, ToteView } from "@/lib/crew";
import { C, RADIUS, TYPE } from "@/theme/tokens";

// The page sheet sits above the home indicator only (same as the agreement sheet).
const HOME_INDICATOR_GAP = 30;
const COLUMNS = 4;

const Tile = ({ tile }: { tile: ToteTile }) => {
  const back = tile.state !== "out";
  const lid = tile.kind === "donation" ? C.donationRed : C.yellowLid;
  const stateText = {
    back: "back",
    saving: "saving",
    out: "still out",
  }[tile.state];
  return (
    <View
      testID={`tote-tile-${tile.code}`}
      accessible
      accessibilityLabel={`${tile.code}, ${tile.kind === "donation" ? "donation bin" : "tote"}, ${stateText}`}
      style={{ flex: 1 / COLUMNS, padding: 4 }}
    >
      <View style={{ opacity: back ? 0.55 : 1 }}>
        <View
          style={{
            height: 9,
            marginHorizontal: -2,
            borderTopLeftRadius: 6,
            borderTopRightRadius: 6,
            borderBottomLeftRadius: 2,
            borderBottomRightRadius: 2,
            backgroundColor: lid,
          }}
        />
        <View
          style={{
            height: 46,
            marginTop: 2,
            marginHorizontal: 2,
            borderBottomLeftRadius: 10,
            borderBottomRightRadius: 10,
            borderTopLeftRadius: 3,
            borderTopRightRadius: 3,
            borderCurve: "continuous",
            backgroundColor: C.blackTote,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            style={[TYPE.mono, { fontSize: 12, color: C.cream }]}
          >
            {tile.code}
          </Text>
        </View>
      </View>
      {back ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            width: 22,
            height: 22,
            borderRadius: 11,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 2,
            borderColor: C.creamBg,
            backgroundColor: tile.state === "back" ? C.sage : C.coral,
          }}
        >
          <Icon
            name={tile.state === "back" ? "checkmark" : "arrow.up"}
            size={10}
            color={C.white}
            weight="heavy"
          />
        </View>
      ) : null}
    </View>
  );
};

const Legend = ({ color, label }: { color: string; label: string }) => (
  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
    <View
      style={{ width: 14, height: 5, borderRadius: 2, backgroundColor: color }}
    />
    <Text style={[TYPE.label, { color: C.inkSoft }]}>{label}</Text>
  </View>
);

export const ToteSheet = ({
  open,
  tiles,
  onClose,
  onScan,
}: {
  open: boolean;
  tiles: readonly ToteTile[];
  onClose: () => void;
  /** Close the sheet and open the camera on the pickup screen. */
  onScan: () => void;
}) => {
  const out = tiles.filter((t) => t.state === "out").length;
  const back = tiles.length - out;
  const [view, setView] = useState<ToteView>(out > 0 ? "out" : "all");
  const [query, setQuery] = useState("");
  const shown = filterTiles(tiles, view, query);
  const hasDonation = tiles.some((t) => t.kind === "donation");

  const empty = (() => {
    if (query.trim()) {
      return `No tote matches “${query.trim()}”.`;
    }
    return view === "out" ? "Every tote is back." : "Nothing scanned yet.";
  })();

  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      testID="tote-sheet"
    >
      <View style={{ flex: 1, backgroundColor: C.creamBg }}>
        <View
          style={{
            gap: 12,
            paddingHorizontal: 20,
            paddingTop: 22,
            paddingBottom: 14,
            borderBottomWidth: 1,
            borderBottomColor: C.creamBorder,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-end",
              justifyContent: "space-between",
            }}
          >
            <View style={{ gap: 2 }}>
              <Text accessibilityRole="header" style={TYPE.section}>
                Every tote
              </Text>
              <Text style={[TYPE.label, { color: C.inkSoft }]}>
                {`${back} of ${tiles.length} back on the truck`}
              </Text>
            </View>
            <Button label="Done" tone="secondary" compact onPress={onClose} />
          </View>
          <ProgressLine
            done={back}
            total={tiles.length}
            track={C.creamBorder}
          />
          <Segments
            label="Show"
            value={view}
            onChange={setView}
            options={[
              { key: "out", label: `Still out ${out}` },
              { key: "back", label: `Back ${back}` },
              { key: "all", label: `All ${tiles.length}` },
            ]}
          />
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              height: 44,
              paddingHorizontal: 14,
              borderRadius: RADIUS.chip,
              borderCurve: "continuous",
              borderWidth: 1,
              borderColor: C.creamBorder,
              backgroundColor: C.white,
            }}
          >
            <Icon name="magnifyingglass" size={14} color={C.inkSoft} />
            <TextInput
              testID="tote-search"
              accessibilityLabel="Find a tote by its sticker code"
              value={query}
              onChangeText={setQuery}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="Find a sticker, e.g. 042"
              placeholderTextColor="#9FB2A9"
              style={[TYPE.mono, { flex: 1, fontSize: 15, color: C.pine }]}
            />
          </View>
        </View>

        <FlatList
          data={shown}
          keyExtractor={(t) => t.code}
          numColumns={COLUMNS}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
          renderItem={({ item }) => <Tile tile={item} />}
          ListEmptyComponent={
            <View style={{ alignItems: "center", gap: 8, paddingVertical: 40 }}>
              <Icon name="shippingbox" size={26} color={C.sage} />
              <Text style={[TYPE.body, { color: C.inkSoft }]}>{empty}</Text>
            </View>
          }
        />

        <View
          style={{
            gap: 10,
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom: HOME_INDICATOR_GAP,
            borderTopWidth: 1,
            borderTopColor: C.creamBorder,
            backgroundColor: C.white,
          }}
        >
          <View
            style={{ flexDirection: "row", gap: 16, justifyContent: "center" }}
          >
            <Legend color={C.yellowLid} label="Tote" />
            {hasDonation ? (
              <Legend color={C.donationRed} label="Donation" />
            ) : null}
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
            >
              <Icon name="checkmark.circle.fill" size={13} color={C.sage} />
              <Text style={[TYPE.label, { color: C.inkSoft }]}>Back</Text>
            </View>
          </View>
          {out > 0 ? (
            <Button
              label={`Scan the ${out} still out`}
              testID="tote-sheet-scan"
              icon={<Icon name="qrcode.viewfinder" size={15} color={C.white} />}
              onPress={onScan}
            />
          ) : null}
        </View>
      </View>
    </Modal>
  );
};
