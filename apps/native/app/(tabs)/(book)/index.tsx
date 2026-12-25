// Book: the same four customer steps as the website's booking wizard (bins & dates,
// details, extras, sign & pay), the same prices, the same route and tax check, and the same
// checkout body. Payment happens on Stripe's hosted page (test mode outside production).
// v2 look: photo hero + cream sheet, package cards, receipt ticket and a floating glass bar.
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, Text, TextInput, View } from "react-native";
import Animated from "react-native-reanimated";

import { AddressField } from "@/components/address-field";
import type { AddressValue } from "@/components/address-field";
import { BarSummary, GlassBar } from "@/components/nav/glass";
import { AppHeader } from "@/components/nav/header-menu";
import { Turnstile } from "@/components/turnstile";
import {
  Body,
  Button,
  Card,
  Chip,
  ErrorText,
  Field,
  Heading,
  Hint,
  Notice,
  Stepper,
  Toggle,
} from "@/components/ui";
import { PackageCard, ReceiptCard } from "@/components/vibrant/cards";
import type { ReceiptLine } from "@/components/vibrant/cards";
import { HelperCard, HelperStrip } from "@/components/vibrant/helpers";
import {
  CreamSheet,
  HeroHeader,
  PHOTOS,
  VibrantScroll,
} from "@/components/vibrant/hero";
import {
  CompactSteps,
  Icon,
  IconTile,
  SectionHead,
  Segments,
  StepHeader,
  ToteIcon,
} from "@/components/vibrant/kit";
import { haptic, useMotion } from "@/components/vibrant/motion";
import { api } from "@/lib/api";
import {
  SHOWN_STEPS,
  checkoutBody,
  isStripeCheckoutUrl,
  newAttemptKey,
  nextAttempt,
  quoteFor,
  routeReady,
  routeRequest,
  validateUpTo,
} from "@/lib/booking";
import type { RouteCheck, ShownStep } from "@/lib/booking";
import { FONTS } from "@/lib/fonts";
import { followBooking } from "@/lib/helpers";
import { failure, send } from "@/lib/http";
import { useServerInfo } from "@/lib/session";
import {
  ADDON_PRICING,
  LONG_DISTANCE_FREE_MILES,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  RENTAL_DAYS_OPTIONS,
  addDaysToIsoDate,
  cityState,
  createInitialBookingValues,
  formatCurrency,
  REPLACEMENT_FEES,
  formatPriceCompact,
  getPackagePrice,
  formatReadableDate,
  formatRentalLength,
  formatUsPhone,
  getAvailableDeliveryWindows,
  getMinDeliveryDate,
  helperLine,
  isOutOfStateCity,
  reconcileDeliveryTiming,
  validateFullBooking,
} from "@/lib/shared";
import type { BookingFormValues, FieldErrors, RentalDays } from "@/lib/shared";
import { C, RADIUS, TYPE } from "@/theme/tokens";

const DATE_CHOICES = 28;
const POPULAR = "small-home";
const shortWindow = (w: string) => w.replaceAll(":00", "").replace(" – ", "–");
const DURATION_LABEL: Record<RentalDays, string> = {
  7: "1 wk",
  14: "2 wks",
  21: "3 wks",
  28: "4 wks",
  30: "30 d",
};
const STEP_LABELS = ["Bins", "Details", "Extras", "Pay"] as const;
const HERO: Record<
  ShownStep,
  { eyebrow: string; title: string; highlight: string }
> = {
  1: {
    eyebrow: "Step 1 of 4 · Bins & dates",
    title: "Pick your",
    highlight: "package.",
  },
  3: {
    eyebrow: "Step 2 of 4 · Details",
    title: "Where to",
    highlight: "deliver?",
  },
  4: {
    eyebrow: "Step 3 of 4 · Extras",
    title: "Need a few",
    highlight: "extras?",
  },
  5: { eyebrow: "Last step", title: "Review", highlight: "& sign." },
};

/** "Best for dorm rooms and partial moves" -> "Dorm rooms and partial moves". */
const benefitLine = (sizing: string) => {
  const s = sizing.replace(/^Best for /u, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

interface CheckoutReply {
  orderId?: string;
  checkoutUrl?: string;
  sessionId?: string;
  error?: string;
}

const ExtraTile = ({ children }: { children: React.ReactNode }) => (
  <View
    style={{
      width: 40,
      height: 40,
      borderRadius: 12,
      borderCurve: "continuous",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: C.cream,
    }}
  >
    {children}
  </View>
);

/** Typed-name signature, drawn as a dashed signing pad. */
const SignaturePad = ({
  value,
  error,
  onChange,
}: {
  value: string;
  error?: string;
  onChange: (t: string) => void;
}) => (
  <View style={{ gap: 8 }}>
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
      }}
    >
      <Text style={[TYPE.eyebrow, { color: C.sage, fontSize: 11 }]}>
        Sign here
      </Text>
      {value ? (
        <Text
          accessibilityRole="button"
          accessibilityLabel="Clear signature"
          onPress={() => {
            haptic.select();
            onChange("");
          }}
          suppressHighlighting
          style={[TYPE.eyebrow, { color: C.coralText, fontSize: 11 }]}
        >
          Clear
        </Text>
      ) : null}
    </View>
    <View
      style={{
        minHeight: 104,
        paddingHorizontal: 18,
        paddingTop: 14,
        paddingBottom: 10,
        justifyContent: "flex-end",
        borderRadius: RADIUS.card,
        borderCurve: "continuous",
        borderWidth: 1.5,
        borderStyle: "dashed",
        borderColor: error ? C.donationRed : C.creamBorder,
        backgroundColor: C.white,
      }}
    >
      <TextInput
        accessibilityLabel="Type your full name to sign"
        value={value}
        onChangeText={onChange}
        autoComplete="name"
        autoCapitalize="words"
        placeholder="Type your full name"
        placeholderTextColor="#B9C8C1"
        style={{
          fontFamily: FONTS.displayBold,
          fontStyle: "italic",
          fontSize: 28,
          color: C.pine,
          paddingVertical: 6,
          borderBottomWidth: 1,
          borderBottomColor: C.creamBorder,
        }}
      />
      <Text style={[TYPE.mono, { fontSize: 11, color: C.sage, marginTop: 6 }]}>
        × Customer signature
      </Text>
    </View>
    <ErrorText>{error}</ErrorText>
  </View>
);

// oxlint-disable-next-line complexity -- keep the four booking steps in one form, as the web wizard does.
const BookScreen = () => {
  const router = useRouter();
  const info = useServerInfo();
  const motion = useMotion();
  const [values, setValues] = useState<BookingFormValues>(() =>
    createInitialBookingValues()
  );
  const [step, setStep] = useState<ShownStep>(1);
  const scrollRef = useRef<ScrollView>(null);
  // Each step opens at its hero, not wherever the last step was scrolled to.
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the step change is the trigger.
  }, [step]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [route, setRoute] = useState<RouteCheck>();
  const [routeError, setRouteError] = useState("");
  const [routeRetry, setRouteRetry] = useState(0);
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [attempt, setAttempt] = useState({ body: "", key: "" });
  const [busy, setBusy] = useState(false);
  const [failureText, setFailureText] = useState("");

  // Helper plans follow package and drop-off changes (same rules as the website).
  const set = (patch: Partial<BookingFormValues>) =>
    setValues((v) => followBooking(v, { ...v, ...patch }));
  const update = (fn: (v: BookingFormValues) => BookingFormValues) =>
    setValues(fn);
  const request = routeRequest(values);
  const requestJson = request ? JSON.stringify(request) : "";
  const ready = routeReady(values, route);
  const quote = quoteFor(values);
  const pkg = MOVE_PACKAGES[values.pkg];
  const windows = getAvailableDeliveryWindows(values.deliveryDate);
  const dates = useMemo(() => {
    const first = getMinDeliveryDate();
    return Array.from({ length: DATE_CHOICES }, (_, i) =>
      addDaysToIsoDate(first, i)
    );
  }, []);

  // Keep the delivery date and window valid as the clock moves (same rule as the website).
  useEffect(() => {
    const fix = reconcileDeliveryTiming(values);
    if (fix) {
      // oxlint-disable-next-line react/set-state-in-effect -- keep the delivery date valid as the clock moves (web rule).
      setValues((v) => followBooking(v, { ...v, ...fix }));
    }
  }, [values]);

  // Route and tax check once both addresses came from the address search.
  useEffect(() => {
    if (!requestJson) {
      return;
    }
    let active = true;
    // oxlint-disable-next-line react/set-state-in-effect -- reset the route error before a new check.
    setRouteError("");
    const timer = setTimeout(() => {
      void send<Omit<RouteCheck, "request">>(api["move-route"].$url(), {
        method: "POST",
        json: JSON.parse(requestJson),
      }).then((reply) => {
        if (!active) {
          return null;
        }
        if (
          !(reply.ok && reply.body && typeof reply.body.travel === "boolean")
        ) {
          setRouteError(
            failure(
              reply,
              "Could not confirm this route. Select the address again."
            )
          );
          return null;
        }
        setRoute({
          ...reply.body,
          request: requestJson,
          taxRateBps: reply.body.taxRateBps ?? null,
        });
        setValues((v) => ({ ...v, outOfTownMove: reply.body.travel }));
        return null;
      });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- routeRetry is the retry trigger.
  }, [requestJson, routeRetry]);

  const goTo = (target: ShownStep) => {
    if (target < step) {
      setErrors({});
      setStep(target);
      return;
    }
    const blocked = validateUpTo(values, target, ready);
    if (blocked) {
      haptic.error();
      setStep(blocked.step);
      setErrors(blocked.errors);
      return;
    }
    setErrors({});
    setStep(target);
  };
  const nextStep = () => {
    const index = SHOWN_STEPS.findIndex((s) => s.id === step);
    goTo(SHOWN_STEPS[Math.min(index + 1, SHOWN_STEPS.length - 1)].id);
  };
  const prevStep = () => {
    const index = SHOWN_STEPS.findIndex((s) => s.id === step);
    setErrors({});
    setStep(SHOWN_STEPS[Math.max(index - 1, 0)].id);
  };
  const clearBooking = () => {
    Alert.alert(
      "Clear this booking?",
      "Your package, dates, contact details and signature will be removed.",
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: () => {
            setValues(createInitialBookingValues());
            setErrors({});
            setFailureText("");
            setAttempt({ body: "", key: "" });
            setStep(1);
          },
        },
      ]
    );
  };

  const pay = async () => {
    const result = validateFullBooking(values);
    if (!(result.valid && result.sanitized) || !ready) {
      const blocked = validateUpTo(values, 5, ready);
      // A valid form can still be blocked by the route check; show that reason too.
      setErrors({ ...result.errors, ...blocked?.errors });
      haptic.error();
      if (blocked) {
        setStep(blocked.step);
      }
      return;
    }
    const body = JSON.stringify(
      checkoutBody(
        result.sanitized,
        route,
        request?.delivery ?? "",
        request?.pickup
      )
    );
    const current = nextAttempt(attempt, body, newAttemptKey);
    setAttempt(current);
    setBusy(true);
    setFailureText("");
    const reply = await send<CheckoutReply>(api.checkout.$url(), {
      method: "POST",
      json: JSON.parse(body),
      headers: {
        "Idempotency-Key": current.key,
        ...(token ? { "cf-turnstile-response": token } : {}),
      },
    });
    setBusy(false);
    if (
      reply.ok &&
      reply.body &&
      isStripeCheckoutUrl(reply.body.checkoutUrl) &&
      reply.body.sessionId
    ) {
      haptic.success();
      // This screen stays mounted behind /checkout. A cancelled or expired
      // checkout keeps its Idempotency-Key on the server, so the next attempt
      // needs a fresh key, and Turnstile tokens are single-use.
      setAttempt({ body: "", key: "" });
      setToken("");
      setResetKey((n) => n + 1);
      router.push({
        pathname: "/checkout",
        params: {
          url: reply.body.checkoutUrl,
          sessionId: reply.body.sessionId,
          orderId: reply.body.orderId ?? "",
        },
      });
      return;
    }
    haptic.error();
    setFailureText(failure(reply, "Checkout unavailable. Please try again."));
    setToken("");
    setResetKey((n) => n + 1);
  };

  const delivery: AddressValue = {
    street: values.deliveryStreet,
    unit: values.deliveryUnit,
    city: values.deliveryCity,
    zip: values.deliveryZip,
    verified: values.deliveryAddressVerified,
  };
  const pickup: AddressValue = {
    street: values.pickupStreet,
    unit: values.pickupUnit,
    city: values.pickupCity,
    zip: values.pickupZip,
    verified: values.pickupAddressVerified,
  };
  const stepIndex = SHOWN_STEPS.findIndex((s) => s.id === step);
  const topErrors = Object.values(errors).filter(Boolean);
  const hero = HERO[step];
  const payBlocked = Boolean(info?.turnstileSiteKey && !token);
  const crossState =
    isOutOfStateCity(values.deliveryCity) ||
    (!values.samePickupAddress && isOutOfStateCity(values.pickupCity));
  const coverageClause =
    crossState || (values.outOfTownMove && !values.samePickupAddress)
      ? `with delivery and pickup (subject to route availability; routes over ${LONG_DISTANCE_FREE_MILES} driving miles include a ${formatPriceCompact(ADDON_PRICING.outOfTownMove)} long-distance pickup fee).`
      : "with statewide delivery and pickup (subject to route availability).";

  const receiptLines: ReceiptLine[] = quote.pricing.lineItems.map((item) => {
    if (item.id === "package") {
      const parts = [
        `${pkg.bins} bins`,
        `${pkg.dollies} ${pkg.dollies === 1 ? "dolly" : "dollies"}`,
      ];
      if (pkg.includesBlankets) {
        parts.push("moving blankets");
      }
      return {
        key: item.id,
        label: pkg.name,
        detail: `${parts.join(" · ")}\n${formatRentalLength(values.rentalDays)} rental · Delivery & pickup included`,
        value: formatCurrency(item.amount),
      };
    }
    const donation = item.id.startsWith("donation");
    return {
      key: item.id,
      label: item.id === "donation-bin-free" ? "Red donation bin" : item.label,
      detail:
        item.id === "donation-bin-free" ? "Free with every order" : undefined,
      value: formatCurrency(item.amount),
      dot: donation ? C.donationRed : undefined,
      muted: item.amount === 0,
    };
  });
  if (values.helperOn) {
    receiptLines.push({
      key: "helpers",
      label: "Packing & Loading Help",
      detail: `${helperLine(values.helperCrew, values.helperHours)}\nLabor only, no truck`,
      value: formatCurrency(quote.labor),
      dot: C.coral,
    });
  }
  if (quote.pricing.promoDiscountAmount > 0) {
    receiptLines.push({
      key: "promo",
      label: quote.pricing.promoLabel ?? "Promo",
      value: `−${formatCurrency(quote.pricing.promoDiscountAmount)}`,
      muted: true,
    });
  }
  const whereCity = ready ? route.city : values.deliveryCity;
  const receiptMeta: ReceiptLine[] = [
    {
      key: "delivery",
      label: "Delivery",
      value: `${formatReadableDate(values.deliveryDate)} · ${shortWindow(values.deliveryWindow)}`,
    },
    {
      key: "pickup",
      label: "Pickup",
      value: `${formatReadableDate(quote.pickupDate)} · ${shortWindow(values.pickupWindow)}`,
    },
    {
      key: "city",
      label: "Where",
      value: whereCity ? cityState(whereCity) : "Address not checked",
    },
    {
      key: "tax",
      label: quote.taxRowLabel,
      value: quote.taxLabel,
      muted: true,
    },
  ];

  const sheetTop =
    step === 5 ? null : (
      <StepHeader
        steps={STEP_LABELS.map((label) => ({ key: label, label })).slice(
          0,
          SHOWN_STEPS.length
        )}
        current={stepIndex}
        onJump={(i) => goTo(SHOWN_STEPS[i].id)}
      />
    );

  return (
    <View style={{ flex: 1, backgroundColor: C.creamBg }}>
      <AppHeader
        onBack={step === 1 ? undefined : prevStep}
        menuTitle="Your booking"
        actions={[
          {
            key: "package",
            label: "Change package",
            icon: "shippingbox",
            hidden: step === 1,
            onPress: () => goTo(1),
          },
          {
            key: "date",
            label: "Change date",
            icon: "calendar",
            hidden: step === 1,
            onPress: () => goTo(1),
          },
          {
            key: "helpers",
            label: "Packing & Loading Help",
            icon: "person.2",
            hidden: step === 4,
            onPress: () => goTo(4),
          },
          {
            key: "contact",
            label: "Contact & address",
            icon: "person.text.rectangle",
            hidden: step === 3,
            onPress: () => goTo(3),
          },
          {
            key: "clear",
            label: "Clear booking",
            icon: "trash",
            destructive: true,
            onPress: clearBooking,
          },
        ]}
      />
      <VibrantScroll ref={scrollRef} clearance="withBar">
        {step === 5 ? (
          <HeroHeader
            minHeight={250}
            eyebrow={hero.eyebrow}
            title={hero.title}
            highlight={hero.highlight}
            top={
              <View style={{ marginBottom: 10 }}>
                <CompactSteps total={4} current={3} label="Sign & pay" />
              </View>
            }
          />
        ) : (
          <HeroHeader
            photo={PHOTOS.crates}
            minHeight={262}
            eyebrow={hero.eyebrow}
            title={hero.title}
            highlight={hero.highlight}
          />
        )}
        <CreamSheet>
          {sheetTop}
          {topErrors.length > 0 && step !== 3 ? (
            <ErrorText>{topErrors[0]}</ErrorText>
          ) : null}

          <Animated.View key={step} entering={motion.enter} style={{ gap: 14 }}>
            {step === 1 && (
              <>
                <Segments
                  label="Rental length"
                  options={RENTAL_DAYS_OPTIONS.map((d) => ({
                    key: d,
                    label: DURATION_LABEL[d],
                  }))}
                  value={values.rentalDays}
                  onChange={(d) => set({ rentalDays: d })}
                />
                <SectionHead
                  title="Bins"
                  aside={`Prices for ${formatRentalLength(values.rentalDays)}`}
                />
                <View style={{ gap: 12 }}>
                  {PACKAGE_ORDER.map((key) => {
                    const p = MOVE_PACKAGES[key];
                    return (
                      <PackageCard
                        key={key}
                        name={p.name}
                        bins={p.bins}
                        dollies={p.dollies}
                        blankets={p.includesBlankets}
                        benefit={benefitLine(p.sizingLabel)}
                        price={formatCurrency(
                          getPackagePrice(key, values.rentalDays)
                        )}
                        popular={key === POPULAR}
                        selected={values.pkg === key}
                        onPress={() => set({ pkg: key })}
                      />
                    );
                  })}
                </View>
                <SectionHead
                  title="Delivery"
                  aside={`Pickup ${formatReadableDate(quote.pickupDate)}`}
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginHorizontal: -20 }}
                  contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
                >
                  {dates.map((iso) => {
                    const [weekday, ...rest] =
                      formatReadableDate(iso).split(", ");
                    return (
                      <Chip
                        key={iso}
                        sublabel={weekday}
                        label={rest.join(", ") || weekday}
                        selected={values.deliveryDate === iso}
                        onPress={() => set({ deliveryDate: iso })}
                      />
                    );
                  })}
                </ScrollView>
                <Card>
                  <Heading>Delivery time</Heading>
                  <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                  >
                    {windows.map((w) => (
                      <Chip
                        key={w}
                        label={shortWindow(w)}
                        selected={values.deliveryWindow === w}
                        onPress={() => set({ deliveryWindow: w })}
                      />
                    ))}
                  </View>
                  <ErrorText>{errors.deliveryWindow}</ErrorText>
                  <Heading>Pickup time</Heading>
                  <Hint>
                    {formatReadableDate(quote.pickupDate)},{" "}
                    {formatRentalLength(values.rentalDays)} after delivery
                  </Hint>
                  <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                  >
                    {getAvailableDeliveryWindows(quote.pickupDate).map((w) => (
                      <Chip
                        key={w}
                        label={shortWindow(w)}
                        selected={values.pickupWindow === w}
                        onPress={() => set({ pickupWindow: w })}
                      />
                    ))}
                  </View>
                  <ErrorText>{errors.pickupWindow}</ErrorText>
                </Card>
              </>
            )}

            {step === 3 && (
              <>
                <SectionHead title="Contact" />
                <Card>
                  <Field
                    label="Full name"
                    value={values.fullName}
                    autoComplete="name"
                    textContentType="name"
                    error={errors.fullName}
                    onChangeText={(t) => set({ fullName: t })}
                  />
                  <Field
                    label="Email"
                    value={values.email}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    textContentType="emailAddress"
                    error={errors.email}
                    onChangeText={(t) => set({ email: t })}
                  />
                  <Field
                    label="Phone"
                    value={values.phone}
                    keyboardType="phone-pad"
                    textContentType="telephoneNumber"
                    error={errors.phone}
                    onChangeText={(t) => set({ phone: formatUsPhone(t) })}
                  />
                </Card>
                <SectionHead title="Address" />
                <Card>
                  <AddressField
                    label="Delivery address"
                    value={delivery}
                    error={
                      errors.deliveryStreet ??
                      errors.deliveryCity ??
                      errors.deliveryZip
                    }
                    onChange={(p) =>
                      set({
                        deliveryStreet: p.street ?? values.deliveryStreet,
                        deliveryUnit: p.unit ?? values.deliveryUnit,
                        deliveryCity: p.city ?? values.deliveryCity,
                        deliveryZip: p.zip ?? values.deliveryZip,
                        deliveryAddressVerified:
                          p.verified ?? values.deliveryAddressVerified,
                      })
                    }
                  />
                  <Toggle
                    label="Pick up from the same address"
                    value={values.samePickupAddress}
                    onChange={(same) =>
                      set({
                        samePickupAddress: same,
                        outOfTownMove: same ? false : values.outOfTownMove,
                      })
                    }
                  />
                  {!values.samePickupAddress && (
                    <AddressField
                      label="Pickup address"
                      value={pickup}
                      error={
                        errors.pickupStreet ??
                        errors.pickupCity ??
                        errors.pickupZip
                      }
                      onChange={(p) =>
                        set({
                          pickupStreet: p.street ?? values.pickupStreet,
                          pickupUnit: p.unit ?? values.pickupUnit,
                          pickupCity: p.city ?? values.pickupCity,
                          pickupZip: p.zip ?? values.pickupZip,
                          pickupAddressVerified:
                            p.verified ?? values.pickupAddressVerified,
                        })
                      }
                    />
                  )}
                  {request && !ready && !routeError ? (
                    <Hint>Checking the route…</Hint>
                  ) : null}
                  {ready ? (
                    <Notice tone="sage">
                      ✓ Route checked: {cityState(route.city)}
                      {route.travel
                        ? `, ${Math.round(route.miles)} miles (out-of-town move)`
                        : ""}
                    </Notice>
                  ) : null}
                  <ErrorText>{routeError}</ErrorText>
                  {routeError && request ? (
                    <Button
                      label="Try the route check again"
                      tone="secondary"
                      onPress={() => setRouteRetry((n) => n + 1)}
                    />
                  ) : null}
                  <Field
                    label="Notes for the driver (optional)"
                    value={values.notes}
                    multiline
                    error={errors.notes}
                    onChangeText={(t) => set({ notes: t })}
                  />
                </Card>
              </>
            )}

            {step === 4 && (
              <>
                <SectionHead title="Help on moving day" aside="Optional" />
                <HelperCard values={values} errors={errors} update={update} />
                <SectionHead title="Add-ons" aside="Optional" />
                <Card>
                  <Stepper
                    leading={
                      <ExtraTile>
                        <ToteIcon size={22} lid={C.yellowLid} />
                      </ExtraTile>
                    }
                    label="Extra 10 bins"
                    detail={`${formatCurrency(ADDON_PRICING.extraTenBins)} each`}
                    value={values.extraTenBins}
                    min={0}
                    max={6}
                    onChange={(n) => set({ extraTenBins: n })}
                  />
                  <Stepper
                    leading={<IconTile icon="cart.fill" size={40} />}
                    label="Extra dollies"
                    detail={`${formatCurrency(ADDON_PRICING.extraDolly)} each`}
                    value={values.extraDollies}
                    min={0}
                    max={4}
                    onChange={(n) => set({ extraDollies: n })}
                  />
                  <Stepper
                    leading={
                      <IconTile
                        icon="square.stack.3d.down.right.fill"
                        size={40}
                        bg={C.cream}
                      />
                    }
                    label="Moving blanket packs"
                    detail={`${formatCurrency(ADDON_PRICING.blanketPack)} each`}
                    value={values.blanketPacks}
                    min={0}
                    max={6}
                    onChange={(n) => set({ blanketPacks: n })}
                  />
                  <Stepper
                    leading={
                      <ExtraTile>
                        <ToteIcon size={22} />
                      </ExtraTile>
                    }
                    label="Red donation bins"
                    detail={`First one free, then ${formatCurrency(ADDON_PRICING.extraDonationBin)} each`}
                    value={values.donationBins}
                    min={1}
                    max={4}
                    onChange={(n) => set({ donationBins: n })}
                  />
                </Card>
                {values.outOfTownMove ? (
                  <Notice tone="coral">
                    Out-of-town move:{" "}
                    {formatCurrency(ADDON_PRICING.outOfTownMove)} is added.
                  </Notice>
                ) : null}
              </>
            )}

            {step === 5 && (
              <>
                <View style={{ marginTop: -26 }}>
                  <ReceiptCard
                    lines={receiptLines}
                    meta={receiptMeta}
                    totalLabel="Before tax"
                    total={quote.due}
                    footnote="Tax is calculated by Stripe at checkout for your address."
                  />
                </View>
                {values.helperOn ? (
                  <HelperStrip values={values} onEdit={() => goTo(4)} />
                ) : null}
                {info?.testPayments ? (
                  <Notice tone="coral">
                    Test checkout. Stripe opens in test mode: no real payment is
                    taken and nothing will be delivered. Use card 4242 4242 4242
                    4242, any future expiry, any 3-digit CVC.
                  </Notice>
                ) : null}
                {ready ? null : (
                  <Notice>
                    Return to Details to verify your delivery address before
                    checkout.
                  </Notice>
                )}
                <Card>
                  <Heading>ArkBins Arkansas Rental Agreement</Heading>
                  <Body strong>Rental period and extensions</Body>
                  <Body>
                    Your rental period is{" "}
                    {formatRentalLength(values.rentalDays)} (
                    {values.rentalDays === 30
                      ? "priced as 4 weeks"
                      : `${values.rentalDays} days`}
                    ), from drop-off on{" "}
                    {formatReadableDate(values.deliveryDate)} to pickup on{" "}
                    {formatReadableDate(quote.pickupDate)}, {coverageClause}{" "}
                    Extra weeks are {formatCurrency(ADDON_PRICING.extraWeek)}{" "}
                    each.
                  </Body>
                  <Body strong>Payment and cancellations</Body>
                  <Body>
                    Full payment is due at checkout. Because we hold bin
                    inventory and schedule a truck for your date, confirmed
                    bookings are non-refundable. Rescheduling is free with at
                    least 48 hours’ notice, subject to availability.
                  </Body>
                  <Body strong>Equipment care</Body>
                  <Body>
                    Normal moving scuffs are expected and never billed. Lost,
                    unreturned, or destroyed bins (
                    {formatPriceCompact(REPLACEMENT_FEES.bin)} each), dollies (
                    {formatPriceCompact(REPLACEMENT_FEES.dolly)} each), or
                    moving blankets (
                    {formatPriceCompact(REPLACEMENT_FEES.blanket)} each) are
                    billed only if missing or damaged beyond normal wear after
                    pickup.
                  </Body>
                  {values.helperOn ? (
                    <>
                      <Body strong>
                        Packing and loading help (labor only, no truck)
                      </Body>
                      <Body>
                        ArkBins helpers (available nationwide) provide labor
                        only: they pack your home and load your bins and
                        furniture into your vehicle. ArkBins does not provide a
                        truck, does not drive, and helpers do not haul in their
                        personal cars, including filled red-lid donation bins.
                        You bring and drive the SUV, truck, or container and are
                        responsible for securing the load. Pianos, safes, and
                        other very heavy items are excluded.
                      </Body>
                    </>
                  ) : null}
                </Card>
                <SignaturePad
                  value={values.eSignature}
                  error={errors.eSignature}
                  onChange={(t) => set({ eSignature: t })}
                />
                <Toggle
                  label={`I have read the agreement above and agree to the Terms, Privacy Policy, and non-refundable booking policy.${
                    values.helperOn
                      ? " I also understand ArkBins provides labor-only help with no moving truck, that helpers never drive my vehicle or carry my belongings (including filled red-lid donation bins) in their personal cars, and that I am responsible for securing the load before driving."
                      : ""
                  }`}
                  value={values.acceptedPolicy}
                  onChange={(ok) => set({ acceptedPolicy: ok })}
                />
                <ErrorText>{errors.acceptedPolicy}</ErrorText>
                <Turnstile
                  siteKey={info?.turnstileSiteKey ?? ""}
                  action="checkout"
                  resetKey={resetKey}
                  onToken={setToken}
                />
                <ErrorText>{failureText}</ErrorText>
              </>
            )}
          </Animated.View>
        </CreamSheet>
      </VibrantScroll>

      {step === 5 ? (
        <GlassBar height={74}>
          <BarSummary
            icon="lock.fill"
            label={
              info?.testPayments
                ? "Test mode · no real charge"
                : "Secure checkout"
            }
            value={quote.due}
          />
          <Button
            label="Pay now"
            testID="pay"
            busy={busy}
            disabled={payBlocked}
            icon={<Icon name="lock.fill" size={14} color={C.white} />}
            onPress={() => {
              void pay();
            }}
          />
        </GlassBar>
      ) : (
        <GlassBar>
          <BarSummary
            label={`${quote.bins} bins · ${formatRentalLength(values.rentalDays)}`}
            value={quote.due}
          />
          <Button
            label="Continue"
            testID="next"
            icon={null}
            onPress={nextStep}
          />
        </GlassBar>
      )}
    </View>
  );
};

export default BookScreen;
