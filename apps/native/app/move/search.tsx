// Search (prototype screen 10): find anything packed, across item names, rooms, labels and
// sticker codes. Results group by bin with the matched words in bold.
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PAGE_PAD, WhiteCard, binTone } from "@/components/move/parts";
import { Icon, Pill, ToteIcon } from "@/components/vibrant/kit";
import { PressScale } from "@/components/vibrant/motion";
import { useMove } from "@/contexts/move-context";
import { plural } from "@/lib/crew";
import { FONTS } from "@/lib/fonts";
import { highlight, itemCount, searchMove } from "@/lib/move";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

const Marked = ({
  text,
  query,
  bold,
}: {
  text: string;
  query: string;
  bold?: boolean;
}) => (
  <Text
    style={{
      fontFamily: bold ? FONTS.bodyBold : FONTS.bodyMedium,
      fontSize: 14.5,
      color: C.pine,
    }}
  >
    {highlight(text, query).map((part, i) => (
      <Text
        // oxlint-disable-next-line react/no-array-index-key -- segments have no id and never reorder.
        key={i}
        style={
          part.hit
            ? { fontFamily: FONTS.bodyHeavy, color: C.coralText }
            : undefined
        }
      >
        {part.text}
      </Text>
    ))}
  </Text>
);

const SearchScreen = () => {
  useStatusBarOnFocus("dark");
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { move } = useMove();
  const [query, setQuery] = useState("");
  const result = searchMove(move?.bins ?? [], query);
  const searching = query.trim().length > 0;

  let summary = "Search item names, rooms, labels and sticker codes.";
  if (searching) {
    summary =
      result.hits.length === 0
        ? `Nothing packed matches "${query.trim()}".`
        : `${plural(result.bins, "bin", "bins")} · ${plural(result.items, "item", "items")}`;
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: C.creamBg,
        paddingTop: insets.top + 12,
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
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            height: 46,
            paddingHorizontal: 14,
            borderRadius: RADIUS.pill,
            backgroundColor: C.white,
            borderWidth: 1.5,
            borderColor: C.pine,
            boxShadow: SHADOW.card,
          }}
        >
          <Icon name="magnifyingglass" size={16} color={C.sage} />
          <TextInput
            autoFocus
            value={query}
            onChangeText={setQuery}
            placeholder="Find anything you packed"
            placeholderTextColor="#8FA79D"
            returnKeyType="search"
            clearButtonMode="while-editing"
            accessibilityLabel="Search your bins"
            testID="move-search"
            style={{
              flex: 1,
              fontFamily: FONTS.bodyMedium,
              fontSize: 15.5,
              color: C.pine,
            }}
          />
        </View>
        <Text
          onPress={() => router.back()}
          suppressHighlighting
          accessibilityRole="button"
          style={{
            fontFamily: FONTS.bodyBold,
            fontSize: 15,
            color: C.coralText,
          }}
        >
          Cancel
        </Text>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          padding: PAGE_PAD,
          paddingBottom: insets.bottom + 40,
          gap: 12,
        }}
      >
        <Text
          style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: C.sage }}
        >
          {summary}
        </Text>
        {result.hits.map((hit) => {
          const items = hit.binMatch ? hit.bin.items : hit.items;
          return (
            <PressScale
              key={hit.bin.code}
              feedback="select"
              accessibilityLabel={`Open ${hit.bin.code}`}
              onPress={() =>
                router.push({
                  pathname: "/move/bin/[code]",
                  params: { code: hit.bin.code },
                })
              }
            >
              <WhiteCard>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <ToteIcon size={34} lid={binTone(hit.bin).lid} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[TYPE.mono, { fontSize: 14, color: C.pine }]}>
                      {hit.bin.code}
                    </Text>
                    <Marked
                      text={hit.bin.label || hit.bin.room || "No room yet"}
                      query={query}
                    />
                  </View>
                  <Pill
                    label={plural(itemCount(hit.bin), "item", "items")}
                    tone="neutral"
                  />
                </View>
                {items.slice(0, 6).map((item) => (
                  <View
                    key={item.id}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      paddingLeft: 46,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Marked text={item.name} query={query} bold />
                    </View>
                    <Text
                      style={[TYPE.mono, { fontSize: 12.5, color: C.sage }]}
                    >
                      ×{item.quantity}
                    </Text>
                  </View>
                ))}
              </WhiteCard>
            </PressScale>
          );
        })}
      </ScrollView>
    </View>
  );
};

export default SearchScreen;
