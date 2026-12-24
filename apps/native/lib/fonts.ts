// Brand typefaces, loaded once in app/_layout.tsx. Screens use FONTS.* as fontFamily.
// Each weight is imported from its own subpath so only these files end up in the bundle.
import { ArchivoBlack_400Regular } from "@expo-google-fonts/archivo-black/400Regular";
import { Fraunces_700Bold } from "@expo-google-fonts/fraunces/700Bold";
import { Fraunces_800ExtraBold } from "@expo-google-fonts/fraunces/800ExtraBold";
import { JetBrainsMono_400Regular } from "@expo-google-fonts/jetbrains-mono/400Regular";
import { JetBrainsMono_500Medium } from "@expo-google-fonts/jetbrains-mono/500Medium";
import { JetBrainsMono_700Bold } from "@expo-google-fonts/jetbrains-mono/700Bold";
import { JetBrainsMono_800ExtraBold } from "@expo-google-fonts/jetbrains-mono/800ExtraBold";
import { PlusJakartaSans_400Regular } from "@expo-google-fonts/plus-jakarta-sans/400Regular";
import { PlusJakartaSans_500Medium } from "@expo-google-fonts/plus-jakarta-sans/500Medium";
import { PlusJakartaSans_600SemiBold } from "@expo-google-fonts/plus-jakarta-sans/600SemiBold";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import { PlusJakartaSans_800ExtraBold } from "@expo-google-fonts/plus-jakarta-sans/800ExtraBold";

export const FONT_FILES = {
  ArchivoBlack_400Regular,
  Fraunces_700Bold,
  Fraunces_800ExtraBold,
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
  JetBrainsMono_700Bold,
  JetBrainsMono_800ExtraBold,
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} as const;

export type FontFamily = keyof typeof FONT_FILES;

export const FONTS = {
  /** Fraunces: big headlines and prices. */
  display: "Fraunces_800ExtraBold",
  displayBold: "Fraunces_700Bold",
  /** Archivo Black: the ARKBINS wordmark and loud labels. */
  wordmark: "ArchivoBlack_400Regular",
  /** Plus Jakarta Sans: body copy, buttons and form fields. */
  body: "PlusJakartaSans_400Regular",
  bodyMedium: "PlusJakartaSans_500Medium",
  bodySemiBold: "PlusJakartaSans_600SemiBold",
  bodyBold: "PlusJakartaSans_700Bold",
  bodyHeavy: "PlusJakartaSans_800ExtraBold",
  /** JetBrains Mono: bin codes, order numbers and other IDs. */
  mono: "JetBrainsMono_400Regular",
  monoMedium: "JetBrainsMono_500Medium",
  monoBold: "JetBrainsMono_700Bold",
  /** Prices and totals. */
  monoHeavy: "JetBrainsMono_800ExtraBold",
} as const satisfies Record<string, FontFamily>;

/** Longest the splash waits for fonts before showing the app with system fonts. */
export const FONT_LOAD_TIMEOUT_MS = 3500;
