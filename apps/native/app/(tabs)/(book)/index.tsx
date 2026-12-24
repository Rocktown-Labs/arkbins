// Book: the same four customer steps as the website's booking wizard (bins & dates,
// details, extras, sign & pay), the same prices, the same route and tax check, and the same
// checkout body. Payment happens on Stripe's hosted page (test mode outside production).
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";

import { AddressField } from "@/components/address-field";
import type { AddressValue } from "@/components/address-field";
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
  Row,
  Screen,
  Stepper,
  Title,
  Toggle,
} from "@/components/ui";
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
import { failure, send } from "@/lib/http";
import { useServerInfo } from "@/lib/session";
import {
  ADDON_PRICING,
  MOVE_PACKAGES,
  PACKAGE_ORDER,
  RENTAL_DAYS_OPTIONS,
  addDaysToIsoDate,
  createInitialBookingValues,
  formatCurrency,
  REPLACEMENT_FEES,
  formatPackagePickerMeta,
  formatPriceCompact,
  getPackagePrice,
  formatReadableDate,
  formatRentalLength,
  formatUsPhone,
  getAvailableDeliveryWindows,
  getMinDeliveryDate,
  reconcileDeliveryTiming,
  validateFullBooking,
} from "@/lib/shared";
import type { BookingFormValues, FieldErrors } from "@/lib/shared";

const DATE_CHOICES = 28;
const shortWindow = (w: string) => w.replaceAll(":00", "").replace(" – ", "–");

interface CheckoutReply {
  orderId?: string;
  checkoutUrl?: string;
  sessionId?: string;
  error?: string;
}

const Steps = ({
  step,
  onJump,
}: {
  step: ShownStep;
  onJump: (s: ShownStep) => void;
}) => (
  <View className="flex-row gap-2">
    {SHOWN_STEPS.map((s, i) => (
      <View key={s.id} className="flex-1">
        <Chip
          label={`${i + 1}. ${s.label}`}
          selected={s.id === step}
          onPress={() => onJump(s.id)}
        />
      </View>
    ))}
  </View>
);

// oxlint-disable-next-line complexity -- keep the four booking steps in one form, as the web wizard does.
const BookScreen = () => {
  const router = useRouter();
  const info = useServerInfo();
  const [values, setValues] = useState<BookingFormValues>(() =>
    createInitialBookingValues()
  );
  const [step, setStep] = useState<ShownStep>(1);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [route, setRoute] = useState<RouteCheck>();
  const [routeError, setRouteError] = useState("");
  const [routeRetry, setRouteRetry] = useState(0);
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [attempt, setAttempt] = useState({ body: "", key: "" });
  const [busy, setBusy] = useState(false);
  const [failureText, setFailureText] = useState("");

  const set = (patch: Partial<BookingFormValues>) =>
    setValues((v) => ({ ...v, ...patch }));
  const request = routeRequest(values);
  const requestJson = request ? JSON.stringify(request) : "";
  const ready = routeReady(values, route);
  const quote = quoteFor(values, ready ? route.taxRateBps : null);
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
      setValues((v) => ({ ...v, ...fix }));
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

  const pay = async () => {
    const result = validateFullBooking(values);
    if (!(result.valid && result.sanitized) || !ready) {
      const blocked = validateUpTo(values, 5, ready);
      setErrors(result.errors);
      if (blocked) {
        setStep(blocked.step);
      }
      return;
    }
    if (!quote.taxKnown) {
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
  const shown = SHOWN_STEPS.find((s) => s.id === step) ?? SHOWN_STEPS[0];
  const topErrors = Object.values(errors).filter(Boolean);

  return (
    <Screen>
      <Title>{shown.title}</Title>
      <Steps step={step} onJump={goTo} />
      {topErrors.length > 0 && step !== 3 ? (
        <ErrorText>{topErrors[0]}</ErrorText>
      ) : null}

      {step === 1 && (
        <>
          <Card>
            <Heading>How long do you need the bins?</Heading>
            <View className="flex-row flex-wrap gap-2">
              {RENTAL_DAYS_OPTIONS.map((d) => (
                <Chip
                  key={d}
                  label={formatRentalLength(d)}
                  selected={values.rentalDays === d}
                  onPress={() => set({ rentalDays: d })}
                />
              ))}
            </View>
          </Card>
          <Card>
            <Heading>Bins</Heading>
            <Hint>Prices for {formatRentalLength(values.rentalDays)}</Hint>
            {PACKAGE_ORDER.map((key) => (
              <Chip
                key={key}
                label={`${MOVE_PACKAGES[key].name} · ${formatPackagePickerMeta(MOVE_PACKAGES[key])} · ${formatCurrency(getPackagePrice(key, values.rentalDays))}`}
                selected={values.pkg === key}
                onPress={() => set({ pkg: key })}
              />
            ))}
          </Card>
          <Card>
            <Heading>Delivery date</Heading>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-2"
            >
              {dates.map((iso) => (
                <Chip
                  key={iso}
                  label={formatReadableDate(iso)}
                  selected={values.deliveryDate === iso}
                  onPress={() => set({ deliveryDate: iso })}
                />
              ))}
            </ScrollView>
            <Hint>
              Pickup {formatReadableDate(quote.pickupDate)} (
              {formatRentalLength(values.rentalDays)} later)
            </Hint>
          </Card>
          <Card>
            <Heading>Delivery time</Heading>
            <View className="flex-row flex-wrap gap-2">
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
            <View className="flex-row flex-wrap gap-2">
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
          <AddressField
            label="Delivery address"
            value={delivery}
            error={
              errors.deliveryStreet ?? errors.deliveryCity ?? errors.deliveryZip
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
                errors.pickupStreet ?? errors.pickupCity ?? errors.pickupZip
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
            <Hint>
              ✓ Route checked: {route.city}
              {route.travel
                ? `, ${Math.round(route.miles)} miles (out-of-town move)`
                : ""}
            </Hint>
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
      )}

      {step === 4 && (
        <Card>
          <Stepper
            label="Extra 10 bins"
            detail={`${formatCurrency(ADDON_PRICING.extraTenBins)} each`}
            value={values.extraTenBins}
            min={0}
            max={6}
            onChange={(n) => set({ extraTenBins: n })}
          />
          <Stepper
            label="Extra dollies"
            detail={`${formatCurrency(ADDON_PRICING.extraDolly)} each`}
            value={values.extraDollies}
            min={0}
            max={4}
            onChange={(n) => set({ extraDollies: n })}
          />
          <Stepper
            label="Moving blanket packs"
            detail={`${formatCurrency(ADDON_PRICING.blanketPack)} each`}
            value={values.blanketPacks}
            min={0}
            max={6}
            onChange={(n) => set({ blanketPacks: n })}
          />
          <Stepper
            label="Red donation bins"
            detail={`First one free, then ${formatCurrency(ADDON_PRICING.extraDonationBin)} each`}
            value={values.donationBins}
            min={1}
            max={4}
            onChange={(n) => set({ donationBins: n })}
          />
          {values.outOfTownMove ? (
            <Notice>
              Out-of-town move: {formatCurrency(ADDON_PRICING.outOfTownMove)} is
              added.
            </Notice>
          ) : null}
        </Card>
      )}

      {step === 5 && (
        <>
          <Card>
            <Heading>Your order</Heading>
            <Row
              label="Package"
              value={`${pkg.name}, ${formatRentalLength(values.rentalDays)}`}
            />
            <Row
              label="Bins"
              value={`${quote.bins} bins, ${quote.dollies} dollies`}
            />
            <Row
              label="Delivery"
              value={`${formatReadableDate(values.deliveryDate)}, ${shortWindow(values.deliveryWindow)}`}
            />
            <Row
              label="Pickup"
              value={`${formatReadableDate(quote.pickupDate)}, ${shortWindow(values.pickupWindow)}`}
            />
            <Row
              label="Subtotal"
              value={formatCurrency(quote.pricing.taxableSubtotal)}
            />
            <Row label="Sales tax" value={quote.taxLabel} />
            <Row
              label="Due today"
              value={quote.taxKnown ? quote.due : "Not available"}
            />
            <Hint>Estimated total. Confirm the final amount at checkout.</Hint>
          </Card>
          {info?.testPayments ? (
            <Notice>
              Test checkout. Stripe opens in test mode: no real payment is taken
              and nothing will be delivered. Use card 4242 4242 4242 4242, any
              future expiry, any 3-digit CVC.
            </Notice>
          ) : null}
          {quote.taxKnown ? null : (
            <Notice>
              {ready
                ? "Online checkout is open only where ArkBins has a verified tax rate (Searcy for now). Contact ArkBins to book this address."
                : "Return to Details to verify your delivery address before checkout."}
            </Notice>
          )}
          <Card>
            <Heading>ArkBins Arkansas Rental Agreement</Heading>
            <Body className="font-semibold">Rental period and extensions</Body>
            <Body>
              Your rental period is {formatRentalLength(values.rentalDays)} (
              {values.rentalDays === 30
                ? "priced as 4 weeks"
                : `${values.rentalDays} days`}
              ), from drop-off on {formatReadableDate(values.deliveryDate)} to
              pickup on {formatReadableDate(quote.pickupDate)}, with statewide
              delivery and pickup (subject to route availability). Extra weeks
              are {formatCurrency(ADDON_PRICING.extraWeek)} each.
            </Body>
            <Body className="font-semibold">Payment and cancellations</Body>
            <Body>
              Full payment is due at checkout. Because we hold bin inventory and
              schedule a truck for your date, confirmed bookings are
              non-refundable. Rescheduling is free with at least 48 hours’
              notice, subject to availability.
            </Body>
            <Body className="font-semibold">Equipment care</Body>
            <Body>
              Normal moving scuffs are expected and never billed. Lost,
              unreturned, or destroyed bins (
              {formatPriceCompact(REPLACEMENT_FEES.bin)} each), dollies (
              {formatPriceCompact(REPLACEMENT_FEES.dolly)} each), or moving
              blankets ({formatPriceCompact(REPLACEMENT_FEES.blanket)} each) are
              billed only if missing or damaged beyond normal wear after pickup.
            </Body>
            <Toggle
              label="I have read the agreement above and agree to the Terms, Privacy Policy, and non-refundable booking policy."
              value={values.acceptedPolicy}
              onChange={(ok) => set({ acceptedPolicy: ok })}
            />
            <ErrorText>{errors.acceptedPolicy}</ErrorText>
            <Field
              label="Type your full name to sign"
              value={values.eSignature}
              autoComplete="name"
              error={errors.eSignature}
              onChangeText={(t) => set({ eSignature: t })}
            />
            <Turnstile
              siteKey={info?.turnstileSiteKey ?? ""}
              action="checkout"
              resetKey={resetKey}
              onToken={setToken}
            />
          </Card>
          <ErrorText>{failureText}</ErrorText>
        </>
      )}

      <View className="flex-row gap-3">
        {step !== 1 && (
          <View className="flex-1">
            <Button label="Back" tone="secondary" onPress={prevStep} />
          </View>
        )}
        <View className="flex-1">
          {step === 5 ? (
            <Button
              label="Continue to checkout"
              testID="pay"
              busy={busy}
              disabled={
                !quote.taxKnown || Boolean(info?.turnstileSiteKey && !token)
              }
              onPress={() => {
                void pay();
              }}
            />
          ) : (
            <Button label="Next" testID="next" onPress={nextStep} />
          )}
        </View>
      </View>
    </Screen>
  );
};

export default BookScreen;
