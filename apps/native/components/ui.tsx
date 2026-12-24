// Plain building blocks for the app's screens, in ArkBins brand colours. Menu and tab bar
// surfaces are not here: those belong to the Liquid Glass design (components/nav/glass.tsx).
import { cn } from "heroui-native";
import type { PropsWithChildren, ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import type { TextInputProps } from "react-native";

export const BRAND = {
  pine: "#103F36",
  sage: "#548674",
  cream: "#FFF0D6",
  creamBg: "#FFF7E8",
  creamBorder: "#E5D7BD",
  coral: "#FF9868",
  coralText: "#D86234",
  donation: "#D92D20",
} as const;

export const Screen = ({
  children,
  className,
}: PropsWithChildren<{ className?: string }>) => (
  <ScrollView
    className={cn("bg-cream-bg flex-1", className)}
    contentContainerClassName="gap-4 p-4 pb-16"
    contentInsetAdjustmentBehavior="automatic"
    keyboardShouldPersistTaps="handled"
  >
    {children}
  </ScrollView>
);

export const Card = ({
  children,
  className,
}: PropsWithChildren<{ className?: string }>) => (
  <View
    className={cn(
      "border-cream-border gap-3 rounded-2xl border bg-white p-4",
      className
    )}
  >
    {children}
  </View>
);

export const Title = ({ children }: PropsWithChildren) => (
  <Text className="text-pine text-2xl font-bold" accessibilityRole="header">
    {children}
  </Text>
);

export const Heading = ({ children }: PropsWithChildren) => (
  <Text className="text-pine text-lg font-semibold" accessibilityRole="header">
    {children}
  </Text>
);

export const Body = ({
  children,
  className,
}: PropsWithChildren<{ className?: string }>) => (
  <Text className={cn("text-pine-deep text-base", className)}>{children}</Text>
);

export const Hint = ({ children }: PropsWithChildren) => (
  <Text className="text-sage text-sm">{children}</Text>
);

export const ErrorText = ({ children }: PropsWithChildren) =>
  children ? (
    <Text
      className="text-donation text-sm font-medium"
      accessibilityRole="alert"
    >
      {children}
    </Text>
  ) : null;

export const Notice = ({ children }: PropsWithChildren) =>
  children ? (
    <View className="bg-cream rounded-xl p-3" accessibilityLiveRegion="polite">
      <Text className="text-pine-deep text-sm">{children}</Text>
    </View>
  ) : null;

type Tone = "primary" | "secondary" | "danger";

const TONES: Record<Tone, { box: string; text: string }> = {
  primary: { box: "bg-pine", text: "text-cream" },
  secondary: { box: "border border-pine bg-white", text: "text-pine" },
  danger: { box: "border border-donation bg-white", text: "text-donation" },
};

export const Button = ({
  label,
  onPress,
  disabled = false,
  busy = false,
  tone = "primary",
  testID,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: Tone;
  testID?: string;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ disabled: disabled || busy, busy }}
    disabled={disabled || busy}
    onPress={onPress}
    testID={testID}
    className={cn(
      "min-h-12 flex-row items-center justify-center gap-2 rounded-full px-5 active:opacity-80",
      TONES[tone].box,
      (disabled || busy) && "opacity-40"
    )}
  >
    {busy && (
      <ActivityIndicator
        color={tone === "primary" ? BRAND.cream : BRAND.pine}
      />
    )}
    <Text className={cn("text-base font-semibold", TONES[tone].text)}>
      {label}
    </Text>
  </Pressable>
);

export const Field = ({
  label,
  error,
  ...input
}: TextInputProps & { label: string; error?: string }) => (
  <View className="gap-1">
    <Text className="text-pine text-sm font-medium">{label}</Text>
    <TextInput
      accessibilityLabel={label}
      placeholderTextColor="#8AA79C"
      className={cn(
        "text-pine-deep min-h-12 rounded-xl border bg-white px-3 text-base",
        error ? "border-donation" : "border-cream-border"
      )}
      {...input}
    />
    <ErrorText>{error}</ErrorText>
  </View>
);

export const Chip = ({
  label,
  selected,
  onPress,
  disabled = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ selected, disabled }}
    disabled={disabled}
    onPress={onPress}
    className={cn(
      "min-h-11 justify-center rounded-full border px-4",
      selected ? "border-pine bg-pine" : "border-cream-border bg-white",
      disabled && "opacity-40"
    )}
  >
    <Text
      className={cn(
        "text-sm font-medium",
        selected ? "text-cream" : "text-pine"
      )}
    >
      {label}
    </Text>
  </Pressable>
);

export const Stepper = ({
  label,
  detail,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  detail?: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) => (
  <View className="flex-row items-center gap-3">
    <View className="flex-1">
      <Text className="text-pine-deep text-base font-medium">{label}</Text>
      {detail ? <Hint>{detail}</Hint> : null}
    </View>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Fewer ${label}`}
      disabled={value <= min}
      onPress={() => onChange(value - 1)}
      className={cn(
        "border-pine size-11 items-center justify-center rounded-full border",
        value <= min && "opacity-30"
      )}
    >
      <Text className="text-pine text-xl">−</Text>
    </Pressable>
    <Text
      className="text-pine w-8 text-center text-lg font-semibold"
      accessibilityLabel={`${label}: ${value}`}
    >
      {value}
    </Text>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`More ${label}`}
      disabled={value >= max}
      onPress={() => onChange(value + 1)}
      className={cn(
        "border-pine size-11 items-center justify-center rounded-full border",
        value >= max && "opacity-30"
      )}
    >
      <Text className="text-pine text-xl">+</Text>
    </Pressable>
  </View>
);

export const Toggle = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) => (
  <Pressable
    accessibilityRole="checkbox"
    accessibilityState={{ checked: value }}
    onPress={() => onChange(!value)}
    className="min-h-11 flex-row items-center gap-3"
  >
    <View
      className={cn(
        "size-6 items-center justify-center rounded-md border-2",
        value ? "border-pine bg-pine" : "border-sage bg-white"
      )}
    >
      {value ? <Text className="text-cream text-sm font-bold">✓</Text> : null}
    </View>
    <Text className="text-pine-deep flex-1 text-base">{label}</Text>
  </Pressable>
);

export const Row = ({ label, value }: { label: string; value: ReactNode }) => (
  <View className="flex-row justify-between gap-4">
    <Text className="text-sage text-base">{label}</Text>
    <Text className="text-pine-deep flex-shrink text-right text-base font-medium">
      {value}
    </Text>
  </View>
);

export const Loading = ({ label }: { label: string }) => (
  <View className="bg-cream-bg flex-1 items-center justify-center gap-3 p-8">
    <ActivityIndicator color={BRAND.pine} />
    <Hint>{label}</Hint>
  </View>
);

export const Progress = ({
  label,
  done,
  total,
  hint,
}: {
  label: string;
  done: number;
  total: number;
  hint: string;
}) => (
  <Card>
    <View className="flex-row justify-between">
      <Text className="text-pine-deep text-base font-medium">{label}</Text>
      <Text className="text-pine text-base font-semibold">
        {done} / {total}
      </Text>
    </View>
    <View className="bg-cream h-2 overflow-hidden rounded-full">
      <View
        className="bg-sage h-2 rounded-full"
        style={{
          width: `${Math.min(100, Math.round((done / Math.max(1, total)) * 100))}%`,
        }}
      />
    </View>
    <Hint>{hint}</Hint>
  </Card>
);
