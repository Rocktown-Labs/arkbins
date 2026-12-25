// Step 4 rental agreement: a compact card that opens the full terms in a sheet.
// The customer scrolls to the end, ticks consent, types their name and signs; the
// card then collapses to a one-line "Signed" summary they can reopen.
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import Animated from "react-native-reanimated";

import { Button, ErrorText, Toggle } from "@/components/ui";
import { Icon, IconTile, Pill } from "@/components/vibrant/kit";
import { PressScale, haptic, useMotion } from "@/components/vibrant/motion";
import { hasScrolledToBottom, isAgreementSigned } from "@/lib/agreement";
import { FONTS } from "@/lib/fonts";
import {
  ADDON_PRICING,
  REPLACEMENT_FEES,
  formatCurrency,
  formatPriceCompact,
  formatReadableDate,
  formatRentalLength,
  sanitizeName,
} from "@/lib/shared";
import type { BookingFormValues, FieldErrors } from "@/lib/shared";
import { C, RADIUS, SHADOW, TYPE } from "@/theme/tokens";

const TITLE = "ArkBins Arkansas Rental Agreement";
// The page sheet sits above the home indicator only; the app's safe-area insets also
// count the tab bar, which the sheet covers, so use a fixed gap here.
const HOME_INDICATOR_GAP = 30;
const BASE_CONSENT =
  "I have read the agreement above and agree to the Terms, Privacy Policy, and non-refundable booking policy.";
const LABOR_CONSENT =
  " I also understand ArkBins provides labor-only help with no moving truck, that helpers never drive my vehicle or carry my belongings (including filled red-lid donation bins) in their personal cars, and that I am responsible for securing the load before driving.";

const consentText = (helperOn: boolean) =>
  `${BASE_CONSENT}${helperOn ? LABOR_CONSENT : ""}`;

interface AgreementProps {
  values: BookingFormValues;
  /** ISO pickup date, from the quote. */
  pickupDate: string;
  /** Delivery coverage sentence that ends Clause 1. */
  coverageClause: string;
}

const ClauseHead = ({ n, children }: { n: number; children: ReactNode }) => (
  <View style={{ gap: 4, marginTop: 6 }}>
    <Text style={[TYPE.eyebrow, { color: C.coralText }]}>Clause {n}</Text>
    <Text
      accessibilityRole="header"
      style={{ fontFamily: FONTS.bodyHeavy, fontSize: 16.5, color: C.pine }}
    >
      {children}
    </Text>
  </View>
);

const ClauseBody = ({ children }: { children: ReactNode }) => (
  <Text
    style={{
      fontFamily: FONTS.bodyMedium,
      fontSize: 15.5,
      lineHeight: 24,
      color: C.pine,
    }}
  >
    {children}
  </Text>
);

/** The legal text, word for word as it stood on Step 4. */
const AgreementText = ({
  values,
  pickupDate,
  coverageClause,
}: AgreementProps) => (
  <View style={{ gap: 10 }}>
    <Text style={[TYPE.section, { fontSize: 22, lineHeight: 28 }]}>
      {TITLE}
    </Text>
    <ClauseHead n={1}>Rental period and extensions</ClauseHead>
    <ClauseBody>
      Your rental period is {formatRentalLength(values.rentalDays)} (
      {values.rentalDays === 30
        ? "priced as 4 weeks"
        : `${values.rentalDays} days`}
      ), from drop-off on {formatReadableDate(values.deliveryDate)} to pickup on{" "}
      {formatReadableDate(pickupDate)}, {coverageClause} Extra weeks are{" "}
      {formatCurrency(ADDON_PRICING.extraWeek)} each.
    </ClauseBody>
    <ClauseHead n={2}>Payment and cancellations</ClauseHead>
    <ClauseBody>
      Full payment is due at checkout. Because we hold bin inventory and
      schedule a truck for your date, confirmed bookings are non-refundable.
      Rescheduling is free with at least 48 hours’ notice, subject to
      availability.
    </ClauseBody>
    <ClauseHead n={3}>Equipment care</ClauseHead>
    <ClauseBody>
      Normal moving scuffs are expected and never billed. Lost, unreturned, or
      destroyed bins ({formatPriceCompact(REPLACEMENT_FEES.bin)} each), dollies
      ({formatPriceCompact(REPLACEMENT_FEES.dolly)} each), or moving blankets (
      {formatPriceCompact(REPLACEMENT_FEES.blanket)} each) are billed only if
      missing or damaged beyond normal wear after pickup.
    </ClauseBody>
    {values.helperOn ? (
      <>
        <ClauseHead n={4}>
          Packing and loading help (labor only, no truck)
        </ClauseHead>
        <ClauseBody>
          ArkBins helpers (available nationwide) provide labor only: they pack
          your home and load your bins and furniture into your vehicle. ArkBins
          does not provide a truck, does not drive, and helpers do not haul in
          their personal cars, including filled red-lid donation bins. You bring
          and drive the SUV, truck, or container and are responsible for
          securing the load. Pianos, safes, and other very heavy items are
          excluded.
        </ClauseBody>
      </>
    ) : null}
    <Text style={[TYPE.mono, { fontSize: 11, color: C.sage, marginTop: 8 }]}>
      End of agreement
    </Text>
  </View>
);

/** Compact typed-name signature pad. */
const SignaturePad = ({
  value,
  placeholder,
  error,
  onChange,
}: {
  value: string;
  placeholder: string;
  error?: string;
  onChange: (t: string) => void;
}) => (
  <View style={{ gap: 6 }}>
    <Text style={[TYPE.eyebrow, { color: C.sage, fontSize: 11 }]}>
      Type your full name
    </Text>
    <View
      style={{
        paddingHorizontal: 16,
        paddingTop: 6,
        paddingBottom: 8,
        borderRadius: RADIUS.chip,
        borderCurve: "continuous",
        borderWidth: 1.5,
        borderStyle: "dashed",
        borderColor: error ? C.donationRed : C.creamBorder,
        backgroundColor: C.white,
      }}
    >
      <TextInput
        testID="agreement-signature"
        accessibilityLabel="Type your full name to sign"
        value={value}
        onChangeText={onChange}
        autoComplete="name"
        autoCapitalize="words"
        autoCorrect={false}
        returnKeyType="done"
        placeholder={placeholder}
        placeholderTextColor="#B9C8C1"
        style={{
          fontFamily: FONTS.displayBold,
          fontStyle: "italic",
          fontSize: 24,
          color: C.pine,
          paddingVertical: 6,
          borderBottomWidth: 1,
          borderBottomColor: C.creamBorder,
        }}
      />
      <Text
        style={[TYPE.mono, { fontSize: 10.5, color: C.sage, marginTop: 4 }]}
      >
        × Customer signature
      </Text>
    </View>
    <ErrorText>{error}</ErrorText>
  </View>
);

const signatureError = (draft: string, fullName: string) => {
  const sig = sanitizeName(draft);
  const name = sanitizeName(fullName);
  if (!sig) {
    return "Type your full name to sign.";
  }
  if (sig.toLowerCase() !== name.toLowerCase()) {
    return `Signature must match your full name (${name}).`;
  }
  return "";
};

const AgreementModal = ({
  open,
  onClose,
  onSign,
  ...agreement
}: AgreementProps & {
  open: boolean;
  onClose: () => void;
  onSign: (signature: string) => void;
}) => {
  const { values } = agreement;
  const motion = useMotion();
  // The section remounts this sheet on each opening, so it starts from the saved
  // state: a valid signature opens unlocked and ready to view or edit.
  const alreadySigned = isAgreementSigned(values);
  const [read, setRead] = useState(alreadySigned);
  const [consent, setConsent] = useState(alreadySigned);
  const [draft, setDraft] = useState(values.eSignature);
  const [tried, setTried] = useState(false);
  const size = useRef({ layout: 0, content: 0, offset: 0 });

  const check = () => {
    const { offset, layout, content } = size.current;
    if (!read && hasScrolledToBottom(offset, layout, content)) {
      setRead(true);
      haptic.select();
    }
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const n = e.nativeEvent;
    size.current = {
      offset: n.contentOffset.y,
      layout: n.layoutMeasurement.height,
      content: n.contentSize.height,
    };
    check();
  };

  const sigError = signatureError(draft, values.fullName);
  const typedMismatch = draft.trim().length > 0 ? sigError : undefined;
  const shownSigError = tried ? sigError : typedMismatch;
  const consentError =
    tried && !consent
      ? "Accept the rental agreement and non-refundable booking policy."
      : undefined;
  const locked = !read;

  const confirm = () => {
    setTried(true);
    if (!consent || sigError) {
      haptic.error();
      return;
    }
    haptic.success();
    onSign(sanitizeName(draft));
  };

  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      testID="agreement-modal"
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, backgroundColor: C.creamBg }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            justifyContent: "space-between",
            paddingHorizontal: 20,
            paddingTop: 22,
            paddingBottom: 14,
            borderBottomWidth: 1,
            borderBottomColor: C.creamBorder,
            backgroundColor: C.creamBg,
          }}
        >
          <View style={{ gap: 4 }}>
            <Text style={[TYPE.eyebrow, { color: C.coralText }]}>
              Step 4 of 4
            </Text>
            <Text accessibilityRole="header" style={TYPE.section}>
              Rental Agreement
            </Text>
          </View>
          <Button label="Close" tone="secondary" compact onPress={onClose} />
        </View>

        <ScrollView
          testID="agreement-scroll"
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 20, paddingBottom: 28 }}
          showsVerticalScrollIndicator
          scrollEventThrottle={16}
          onScroll={onScroll}
          onLayout={(e) => {
            size.current.layout = e.nativeEvent.layout.height;
            check();
          }}
          onContentSizeChange={(_w, h) => {
            size.current.content = h;
            check();
          }}
        >
          <AgreementText {...agreement} />
        </ScrollView>

        <View
          style={{
            gap: 10,
            paddingHorizontal: 20,
            paddingTop: 14,
            paddingBottom: HOME_INDICATOR_GAP,
            borderTopWidth: 1,
            borderTopColor: C.creamBorder,
            backgroundColor: C.white,
            boxShadow: SHADOW.sheet,
          }}
        >
          {locked ? (
            <View
              accessibilityLiveRegion="polite"
              style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
            >
              <Icon name="lock.fill" size={13} color={C.coralText} />
              <Text
                style={{
                  flex: 1,
                  fontFamily: FONTS.bodyBold,
                  fontSize: 13.5,
                  color: C.coralText,
                }}
              >
                Scroll to the bottom of the agreement to sign
              </Text>
              <Icon name="arrow.down" size={13} color={C.coralText} />
            </View>
          ) : null}
          {locked ? null : (
            <Animated.View entering={motion.enter} style={{ gap: 10 }}>
              <Toggle
                label={consentText(values.helperOn)}
                value={consent}
                onChange={setConsent}
              />
              <ErrorText>{consentError}</ErrorText>
              <SignaturePad
                value={draft}
                placeholder={
                  sanitizeName(values.fullName) || "Type your full name"
                }
                error={shownSigError}
                onChange={setDraft}
              />
            </Animated.View>
          )}
          <Button
            label="Agree & sign"
            testID="agreement-confirm"
            disabled={locked}
            icon={<Icon name="signature" size={15} color={C.white} />}
            onPress={confirm}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

/** Step 4 agreement card plus its signing sheet. */
export const AgreementSection = ({
  errors,
  onSigned,
  ...agreement
}: AgreementProps & {
  errors: FieldErrors;
  /** Save consent and the cleaned signature, and clear their errors. */
  onSigned: (signature: string) => void;
}) => {
  const { values } = agreement;
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  const signed = isAgreementSigned(values);
  const error = errors.acceptedPolicy ?? errors.eSignature;
  const show = () => {
    haptic.select();
    setSession((n) => n + 1);
    setOpen(true);
  };

  const modal = (
    <AgreementModal
      key={session}
      {...agreement}
      open={open}
      onClose={() => setOpen(false)}
      onSign={(sig) => {
        onSigned(sig);
        setOpen(false);
      }}
    />
  );

  if (signed) {
    return (
      <>
        <PressScale
          testID="agreement-card-signed"
          accessibilityRole="button"
          accessibilityLabel={`Rental Agreement signed by ${sanitizeName(values.eSignature)}. View agreement`}
          feedback="select"
          onPress={show}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingVertical: 10,
            paddingHorizontal: 12,
            borderRadius: RADIUS.chip,
            borderCurve: "continuous",
            borderWidth: 1,
            borderColor: "#C9DDD3",
            backgroundColor: C.sageBg,
          }}
        >
          <IconTile icon="checkmark" bg={C.pine} color={C.coral} size={30} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: FONTS.bodyHeavy,
                fontSize: 14,
                color: C.pine,
              }}
            >
              Rental Agreement · Signed
            </Text>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: FONTS.bodyMedium,
                fontSize: 12.5,
                color: C.sage,
              }}
            >
              Signed by {sanitizeName(values.eSignature)}
            </Text>
          </View>
          <Pill label="View" tone="sage" />
        </PressScale>
        {modal}
      </>
    );
  }

  const resign = values.eSignature.trim().length > 0;
  return (
    <View style={{ gap: 6 }}>
      <PressScale
        testID="agreement-card"
        accessibilityRole="button"
        accessibilityLabel={`${TITLE}. Required. Tap to read and sign`}
        feedback="select"
        onPress={show}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          padding: 14,
          borderRadius: RADIUS.card,
          borderCurve: "continuous",
          borderWidth: error ? 1.5 : 1,
          borderColor: error ? C.donationRed : C.creamBorder,
          backgroundColor: C.white,
          boxShadow: SHADOW.card,
        }}
      >
        <IconTile icon="doc.text.fill" size={40} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[TYPE.cardTitle, { fontSize: 16, lineHeight: 20 }]}>
            {TITLE}
          </Text>
          <Text
            style={{
              fontFamily: FONTS.bodyMedium,
              fontSize: 12.5,
              color: C.sage,
            }}
          >
            {resign
              ? "Updated terms or name · Tap to re-sign"
              : "Tap to read, scroll to bottom, and sign"}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: 8 }}>
          <Pill label="Required" tone="coralSoft" />
          <Icon name="chevron.right" size={14} color={C.sage} />
        </View>
      </PressScale>
      <ErrorText>{error}</ErrorText>
      {modal}
    </View>
  );
};
