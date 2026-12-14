"use client";
import { usePricing } from "@/providers/pricing-provider";
import { bookingDueNow, feeLabel, toCedis, formatMoney } from "@/lib/pricing";
import type { BookingSnapshot } from "./api";

import { Input, Skeleton, Spinner, Textarea } from "@/components/ui";
import {
  BookingAvailabilityError,
  bookingAvailabilityAlert,
  fetchAvailability,
  fetchBookingFulfilment,
  fetchBookingSlots,
  fetchBookingStatus,
  fetchConversationPriceCard,
  fetchCustomBookingSlots,
  initializeDeposit,
  reserveBooking,
  reserveCustomBooking,
  type AvailabilityDay,
  type BookingFulfilment,
  type BookingSlot,
  type CustomPriceCard,
  type DayState,
} from "@/features/booking/api";
import {
  fetchGuestBookingStatus,
  initializeGuestDeposit,
  looksLikePhone,
  rememberGuestDetails,
  reserveGuestBooking,
  saveGuestBooking,
  savedGuestDetails,
} from "@/features/booking/guest";
import { useAuth } from "@/providers/auth-provider";
import { BookingConfirmation } from "@/features/messaging/BookingConfirmation";
import { useConvex } from "convex/react";
import { api as convexApi } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { AppError, userMessage } from "@/lib/errors";
import { useMessaging } from "@/providers/messaging-provider";
import { formatTime12 } from "@/features/booking/time-format";
import { fetchProfessionalName } from "@/features/services/api";
import { duration, type Service } from "@/features/services/data";
import { useBookingCatalogue } from "./queries";
import { cn } from "@/lib/utils";
import { useToast } from "@/providers/toast-provider";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  ChevronLeft,
  ChevronRight,
  Home,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Sparkles,
  Store,
  Ticket,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

type Step = "date" | "time" | "summary" | "confirmed";

const STEPS: Step[] = ["date", "time", "summary"];

const pad = (value: number) => String(value).padStart(2, "0");
const iso = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const monthStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
const moveMonth = (date: Date, months: number) =>
  new Date(date.getFullYear(), date.getMonth() + months, 1);
const monthDays = (date: Date) =>
  Array.from(
    { length: new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate() },
    (_, index) => new Date(date.getFullYear(), date.getMonth(), index + 1),
  );
const longDate = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("en-GB", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

/** Availability is a traffic light, on both clients. */
const DAY_DOT: Record<DayState, string> = {
  available: "bg-success",
  limited: "bg-warning",
  full: "bg-danger",
  closed: "bg-line",
};

const NO_SERVICES: Service[] = [];

const EMPTY_FULFILMENT: BookingFulfilment = {
  offersMobile: false,
  travelFee: 0,
  businessAddress: null,
  countryCode: "GH",
  depositRequired: true,
  phone: null,
};

/**
 * Booking, in the three decisions the app asks for: which day, which time, and
 * a last look at the money. The deposit handoff is identical — reserve
 * server-side, hand off to Paystack, and let `/booking/return` confirm.
 *
 * Signed out, it is a guest booking (features/booking/guest.ts): the summary
 * also asks for a name and phone number, and the Sheree team sends the
 * booking updates on WhatsApp. Price cards still need an account.
 */
export function BookingFlow({ professionalId }: { professionalId: string }) {
  const pricing = usePricing();
  const [snapshot, setSnapshot] = useState<BookingSnapshot | null>(null);
  const money = (value: number) => formatMoney(value, snapshot?.currency ?? pricing.config.currency);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { status: messagingStatus } = useMessaging();
  const { user, loading: authLoading } = useAuth();
  // Undefined when messaging isn't configured (no Convex provider).
  const convex = useConvex() as ReturnType<typeof useConvex> | undefined;
  const serviceId = searchParams.get("service") ?? "";
  /** Set when the customer arrived from a conversation price card. */
  const priceCardId = searchParams.get("priceCard") ?? "";
  const isCustomBooking = Boolean(priceCardId);
  /** Nobody signed in: book with a name and phone number instead. */
  const guest = !authLoading && !user && !isCustomBooking;
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestToken, setGuestToken] = useState("");
  const [guestTouched, setGuestTouched] = useState(false);
  const guestNameValid = guestName.trim().length > 0;
  const guestPhoneValid = looksLikePhone(guestPhone);

  const [step, setStep] = useState<Step>("date");
  /**
   * A catalogue booking's services, name and fulfilment, from the short-lived
   * `booking-flow:` cache (a quick revisit paints at once). The route segment
   * can be a handle (`/booking/janedoe`) or a profile id; every booking RPC
   * takes the profile uuid, so the catalogue resolves it up front.
   */
  const catalogue = useBookingCatalogue(priceCardId ? null : professionalId);
  // A price card is read fresh every time: its status decides if it can be booked.
  const [customCard, setCustomCard] = useState<CustomPriceCard | null>(null);
  const [customError, setCustomError] = useState("");
  const [customName, setCustomName] = useState("");
  const [customFulfilment, setCustomFulfilment] = useState<BookingFulfilment>(EMPTY_FULFILMENT);
  const [customReady, setCustomReady] = useState(false);
  const [customLoadError, setCustomLoadError] = useState(false);
  const [completedCustomBookingId, setCompletedCustomBookingId] = useState("");
  const services = catalogue.data?.services ?? NO_SERVICES;
  const professionalName = isCustomBooking ? customName : (catalogue.data?.name ?? "");
  const fulfilment = isCustomBooking ? customFulfilment : (catalogue.data?.fulfilment ?? EMPTY_FULFILMENT);
  const ready = isCustomBooking ? customReady : Boolean(catalogue.data || catalogue.error);
  const loadError = isCustomBooking ? customLoadError : Boolean(catalogue.error && !catalogue.data);
  const resolvedProfileId = catalogue.data?.profileId ?? "";
  const bookingProfileId = customCard?.professionalProfileId ?? resolvedProfileId;

  const [days, setDays] = useState<AvailabilityDay[]>([]);
  const [availabilityLoading, setAvailabilityLoading] = useState(true);
  const [availabilityError, setAvailabilityError] = useState(false);
  const [availabilityAttempt, setAvailabilityAttempt] = useState(0);
  const [visibleMonth, setVisibleMonth] = useState(() => monthStart(new Date()));
  const [selectedDate, setSelectedDate] = useState("");
  const [slots, setSlots] = useState<BookingSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState(false);
  const [selectedTime, setSelectedTime] = useState("");
  const [notes, setNotes] = useState("");
  const [mobileService, setMobileService] = useState(false);

  const [saving, setSaving] = useState(false);
  const [bookingId, setBookingId] = useState("");
  const [bookingReference, setBookingReference] = useState("");
  const [bookingStatus, setBookingStatus] = useState<"requested" | "confirmed">("confirmed");

  /**
   * A price card becomes the service being booked, but its price and duration
   * come from the Postgres mirror — this object is only a view of that row.
   */
  const customService = useMemo<Service | null>(
    () =>
      customCard
        ? {
            id: `price-card-${customCard.id}`,
            name: customCard.serviceName,
            category: "Custom service",
            price: customCard.price,
            durationMinutes: customCard.durationMinutes,
            description: customCard.description ?? "",
            image: "",
            active: true,
          }
        : null,
    [customCard],
  );

  const service = useMemo(
    () => customService ?? services.find((item) => item.id === serviceId) ?? null,
    [customService, serviceId, services],
  );

  // Only a price-card booking depends on messaging, so a catalogue booking
  // never reloads when the messaging connection changes.
  const cardGate = !priceCardId
    ? "none"
    : messagingStatus === "loading"
      ? "wait"
      : messagingStatus === "ready"
        ? "ready"
        : "unavailable";
  // A price card's load: everything the checkout needs to describe it.
  useEffect(() => {
    if (!priceCardId) return;
    let active = true;
    const load = async () => {
      // Price cards live in Convex: wait for messaging to sign in first.
      if (cardGate === "wait") return;
      if (cardGate !== "ready" || !convex) {
        throw new AppError("Messaging isn’t available right now, so this price card can’t be opened. Try again shortly.");
      }
      // The booking link names the professional by account id (the chat peer).
      const card = await fetchConversationPriceCard(priceCardId, professionalId, (id) =>
        convex.query(convexApi.priceCards.get, { priceCardId: id as Id<"priceCards"> }),
      );
      if (!card) {
        throw new AppError("This price card is no longer available.");
      }
      if (card.status === "cancelled") {
        throw new AppError("This price card was withdrawn by your professional.");
      }
      if (card.status === "booked" || card.bookingId) {
        throw new AppError("This price card has already been booked.");
      }
      if (card.expiresAt && new Date(card.expiresAt).getTime() <= Date.now()) {
        throw new AppError("This price card has expired. Ask your professional for a fresh offer.");
      }

      const [nextName, nextFulfilment] = await Promise.all([
        fetchProfessionalName(card.professionalProfileId).catch(() => ""),
        fetchBookingFulfilment(card.professionalProfileId).catch(() => null),
      ]);
      if (!active) return;
      setCustomCard(card);
      setCustomName(nextName);
      if (nextFulfilment) setCustomFulfilment(nextFulfilment);
      setCustomReady(true);
    };

    load().catch((cause) => {
      if (!active) return;
      setCustomError(userMessage(cause, "This price card could not be opened.", "booking.priceCard"));
      setCustomLoadError(true);
      setCustomReady(true);
    });

    return () => {
      active = false;
    };
  }, [cardGate, convex, priceCardId, professionalId]);

  // A price card belongs to a conversation, so it needs the account behind it.
  useEffect(() => {
    if (authLoading || user || !priceCardId) return;
    const here = `${window.location.pathname}${window.location.search}`;
    router.replace(`/sign-in?next=${encodeURIComponent(here)}`);
  }, [authLoading, priceCardId, router, user]);

  // A returning guest's name and number, from their last booking here.
  useEffect(() => {
    if (!guest) return;
    const saved = savedGuestDetails();
    setGuestName((current) => current || saved.name);
    setGuestPhone((current) => current || saved.phone);
  }, [guest]);

  // A catalogue booking always starts from a chosen service. A price-card
  // booking already has one, so it never redirects to the service menu.
  useEffect(() => {
    if (!ready || loadError || isCustomBooking) return;
    if (!service) router.replace(`/services/${professionalId}`);
  }, [isCustomBooking, loadError, professionalId, ready, router, service]);

  const calendar = useMemo(() => monthDays(visibleMonth), [visibleMonth]);
  const firstMonth = useMemo(() => monthStart(new Date()), []);
  const lastMonth = useMemo(() => moveMonth(firstMonth, 11), [firstMonth]);

  useEffect(() => {
    if (!bookingProfileId) return;
    if (isCustomBooking && !customCard) return;
    if (!isCustomBooking && !serviceId) return;
    let active = true;
    setAvailabilityLoading(true);
    setAvailabilityError(false);

    const today = new Date();
    const from =
      visibleMonth.getFullYear() === today.getFullYear() &&
      visibleMonth.getMonth() === today.getMonth()
        ? today
        : visibleMonth;

    fetchAvailability(
      bookingProfileId,
      isCustomBooking ? null : serviceId,
      iso(from),
      calendar.length,
    )
      .then((next) => {
        if (active) setDays((next ?? []) as AvailabilityDay[]);
      })
      .catch(() => {
        // Never invent a calendar: a made-up "available" day leads straight
        // to an empty time list that reads as "This day filled up".
        if (!active) return;
        setDays([]);
        setAvailabilityError(true);
      })
      .finally(() => {
        if (active) setAvailabilityLoading(false);
      });

    return () => {
      active = false;
    };
  }, [availabilityAttempt, bookingProfileId, calendar, customCard, isCustomBooking, serviceId, visibleMonth]);

  const stateOf = useCallback(
    (date: string) => days.find((day) => day.date === date)?.state ?? "closed",
    [days],
  );

  const loadSlots = useCallback(
    async (date: string) => {
      if (!date) return;
      if (isCustomBooking && !customCard) return;
      const durationMinutes = customCard?.durationMinutes;
      if (!isCustomBooking && !serviceId) return;
      setSlotsLoading(true);
      setSlotsError(false);
      try {
        const next =
          isCustomBooking && durationMinutes
            ? await fetchCustomBookingSlots(bookingProfileId, durationMinutes, date)
            : await fetchBookingSlots(bookingProfileId, serviceId, date);
        setSlots(next);
        if (!next.some((slot) => slot.time === selectedTime && slot.available)) {
          setSelectedTime("");
        }
      } catch {
        setSlots([]);
        setSlotsError(true);
      } finally {
        setSlotsLoading(false);
      }
    },
    [bookingProfileId, customCard?.durationMinutes, isCustomBooking, selectedTime, serviceId],
  );

  const goBack = () => {
    if (step === "date") {
      router.back();
      return;
    }
    setStep(step === "time" ? "date" : step === "summary" ? "time" : "date");
  };

  const totals = pricing.financials(service?.price ?? 0);
  const fee = snapshot ? Number(snapshot.sheree_fee_amount ?? 0) : toCedis(totals.fee);
  const selectedTravelFee = mobileService ? fulfilment.travelFee : 0;
  const deposit = snapshot ? toCedis(bookingDueNow(snapshot)) : toCedis(totals.deposit) + fee;

  const confirm = async () => {
    if (!service || !selectedDate || !selectedTime) return;
    if (guest && (!guestNameValid || !guestPhoneValid)) {
      setGuestTouched(true);
      return;
    }
    setSaving(true);
    // Professionals and availability are Ghana-first (Africa/Accra, UTC year-round).
    const start = new Date(`${selectedDate}T${selectedTime}:00Z`);

    try {
      let id = bookingId;
      let stored = snapshot;
      let token = guestToken;
      if (!id && guest) {
        const name = guestName.trim();
        const booking = await reserveGuestBooking({
          serviceId: service.id,
          startsAt: start.toISOString(),
          notes,
          mobileService,
          name,
          phone: guestPhone.trim(),
        });
        rememberGuestDetails({ name, phone: guestPhone.trim() });
        stored = booking.snapshot;
        setSnapshot(stored);
        id = booking.id;
        token = booking.token;
        setBookingId(id);
        setGuestToken(token);
        setBookingReference(booking.reference);
        const status = booking.status === "confirmed" ? "confirmed" : "requested";
        setBookingStatus(status);
        saveGuestBooking({
          bookingId: id,
          token,
          name,
          phone: guestPhone.trim(),
          professionalKey: professionalId,
          professionalName: professionalName || "your beautician",
          serviceName: service.name,
          date: selectedDate,
          time: selectedTime,
          reference: booking.reference,
          // Paid bookings land on their approved status; only "requested" needs saying.
          status,
          dueNow: toCedis(bookingDueNow(stored)),
        });
      } else if (!id) {
        // A price-card booking goes through the conversation RPC, which reads
        // the mirrored price itself. `service.id` is never sent for it.
        const booking = customCard
          ? await reserveCustomBooking(
              customCard.id,
              start.toISOString(),
              notes,
              mobileService,
            )
          : await reserveBooking(
              service.id,
              start.toISOString(),
              notes,
              mobileService,
            );
        stored = booking.snapshot;
        setSnapshot(stored);
        id = booking.id;
        setBookingId(id);
        setBookingReference(booking.reference);
        // A deposit-free booking is already requested/confirmed; one awaiting
        // payment shows its post-payment state once paid.
        setBookingStatus(booking.status === "confirmed" ? "confirmed" : "requested");
        if (customCard) setCompletedCustomBookingId(id);
      }

      if (stored && bookingDueNow(stored) === 0) {
        setStep("confirmed");
        return;
      }

      const session = guest ? await initializeGuestDeposit(id, token) : await initializeDeposit(id);
      if (session.paid) {
        // Nothing was due: the server promoted the booking straight away.
        const status = await (guest ? fetchGuestBookingStatus(id, token) : fetchBookingStatus(id)).catch(() => null);
        if (status === "confirmed" || status === "requested") setBookingStatus(status);
        setStep("confirmed");
        return;
      }
      if (session.authorizationUrl) {
        // Paystack takes over the tab; `/booking/return` verifies on the way back.
        window.location.href = session.authorizationUrl;
        return;
      }
      throw new Error("We couldn’t open the payment page. Please try again.");
    } catch (cause) {
      if (cause instanceof BookingAvailabilityError) {
        setBookingId("");
        setGuestToken("");
        setSnapshot(null);
        setStep("time");
        await loadSlots(selectedDate);
        const alert = bookingAvailabilityAlert(cause.message);
        toast(alert.title, { tone: "error", detail: alert.message });
      } else {
        toast("Payment could not start", {
          tone: "error",
          detail: userMessage(cause, "Please try again.", "booking.checkout"),
        });
      }
    } finally {
      setSaving(false);
    }
  };

  if (!ready) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-12 w-full rounded-tile" />
        <Skeleton className="h-[280px] w-full rounded-card" />
      </div>
    );
  }

  if (customError) {
    return (
      <div className="rounded-card bg-surface p-8 text-center shadow-card">
        <h2 className="text-title text-ink">This offer can’t be booked</h2>
        <p className="mt-2 text-caption text-muted">{customError}</p>
        <div className="mt-5 flex flex-col items-center gap-3">
          <Link href="/messages" className="text-caption font-bold text-primary">
            Back to messages
          </Link>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-card bg-surface p-8 text-center shadow-card">
        <h2 className="text-title text-ink">Booking could not load</h2>
        <p className="mt-1 text-caption text-muted">Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 text-caption font-bold text-primary"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!service) {
    return (
      <div className="flex min-h-[40dvh] items-center justify-center">
        <Spinner label="Opening the service menu" />
      </div>
    );
  }

  if (step === "confirmed") {
    return (
      <>
        <ConfirmedScreen
          bookingReference={bookingReference}
          status={bookingStatus}
          serviceName={service.name}
          professionalName={professionalName || "The professional"}
          date={selectedDate}
          time={selectedTime}
          deposit={deposit}
          depositRequired={deposit > 0}
          guestPhone={guest ? guestPhone.trim() : undefined}
          professionalId={professionalId}
        />
        {messagingStatus === "ready" && customCard && completedCustomBookingId ? (
          <BookingConfirmation
            priceCardId={customCard.id}
            bookingId={completedCustomBookingId}
          />
        ) : null}
      </>
    );
  }

  const stepNumber = STEPS.indexOf(step) + 1;
  const canGoBack = visibleMonth.getTime() > firstMonth.getTime();
  const canGoForward = visibleMonth.getTime() < lastMonth.getTime();
  const availableSlots = slots.filter((slot) => slot.available).length;
  const ctaDisabled =
    saving ||
    // Signed in or not is only known once the stored login has been read.
    (step === "summary" && authLoading && !isCustomBooking) ||
    (step === "date" ? !selectedDate : step === "time" ? !selectedTime : false);

  return (
    <div className="flex flex-col">
      <div className="mb-6 flex h-12 items-center gap-4">
        <button
          type="button"
          aria-label="Go back"
          onClick={goBack}
          className="flex size-[42px] shrink-0 items-center justify-center rounded-full bg-surface text-ink transition active:scale-95"
        >
          <ArrowLeft aria-hidden className="size-5" />
        </button>
        <div
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={3}
          aria-valuenow={stepNumber}
          aria-label={`Step ${stepNumber} of 3`}
          className="flex flex-1 gap-[5px]"
        >
          {STEPS.map((name, index) => (
            <span
              key={name}
              className={cn(
                "h-1 flex-1 rounded-full",
                index <= STEPS.indexOf(step) ? "bg-primary" : "bg-line",
              )}
            />
          ))}
        </div>
        <p className="text-caption text-muted">{stepNumber} / 3</p>
        {fulfilment.phone ? (
          <a
            href={`tel:${fulfilment.phone.replace(/[^\d+]/g, "")}`}
            aria-label={`Call ${professionalName || "the professional"}`}
            className="flex size-[42px] shrink-0 items-center justify-center rounded-full bg-tint text-primary transition active:scale-95"
          >
            <Phone aria-hidden className="size-5" />
          </a>
        ) : null}
      </div>

      {messagingStatus === "ready" && customCard && completedCustomBookingId ? (
        <BookingConfirmation
          priceCardId={customCard.id}
          bookingId={completedCustomBookingId}
        />
      ) : null}

      {customCard ? (
        <div className="mb-5 flex items-start gap-3 rounded-card bg-tint px-4 py-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-ink">
            <Ticket aria-hidden className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[1.2px] text-primary">
              From your conversation
            </p>
            <p className="truncate text-body font-bold text-ink">{customCard.serviceName}</p>
            <p className="text-caption text-muted">
              {money(customCard.price)} · {duration(customCard.durationMinutes)}
              {customCard.expiresAt
                ? ` · offer holds until ${new Date(customCard.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
                : ""}
            </p>
          </div>
        </div>
      ) : null}

      {step === "date" ? (
        <>
          <p className="text-[10px] leading-[14px] font-bold tracking-[1.8px] text-primary uppercase">
            Choose a day
          </p>
          <h1 className="mt-1 text-page text-ink">When works for you?</h1>
          <p className="mt-1 text-body text-muted">
            Availability updates as appointments are booked.
          </p>

          <div className="mt-6 mb-6 flex flex-wrap gap-3">
            {(["available", "limited", "full", "closed"] as DayState[]).map((name) => (
              <span key={name} className="flex items-center gap-1">
                <span className={cn("size-[7px] rounded-full", DAY_DOT[name])} />
                <span className="text-[10px] font-medium text-muted capitalize">{name}</span>
              </span>
            ))}
          </div>

          {availabilityLoading ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-[42px] w-full rounded-tile" />
              <Skeleton className="h-[280px] w-full rounded-card" />
            </div>
          ) : availabilityError ? (
            <div className="flex flex-col items-center gap-1 rounded-card bg-surface p-8 text-center shadow-card">
              <CalendarDays aria-hidden className="size-6 text-primary" />
              <p className="mt-1 text-title text-ink">We couldn’t load availability</p>
              <p className="text-caption text-muted">Check your connection and try again.</p>
              <button
                type="button"
                onClick={() => setAvailabilityAttempt((count) => count + 1)}
                className="mt-3 rounded-field bg-raised px-4 py-2 text-caption font-bold text-ink"
              >
                Try again
              </button>
            </div>
          ) : (
            <div className="rounded-card bg-surface p-2 shadow-card">
              <div className="flex h-12 items-center justify-between px-1">
                <button
                  type="button"
                  aria-label="Previous month"
                  disabled={!canGoBack}
                  onClick={() => setVisibleMonth((current) => moveMonth(current, -1))}
                  className="flex size-10 items-center justify-center rounded-field bg-raised text-ink transition disabled:opacity-30"
                >
                  <ChevronLeft aria-hidden className="size-5" />
                </button>
                <h2 aria-live="polite" className="text-body font-bold text-ink">
                  {visibleMonth.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
                </h2>
                <button
                  type="button"
                  aria-label="Next month"
                  disabled={!canGoForward}
                  onClick={() => setVisibleMonth((current) => moveMonth(current, 1))}
                  className="flex size-10 items-center justify-center rounded-field bg-raised text-ink transition disabled:opacity-30"
                >
                  <ChevronRight aria-hidden className="size-5" />
                </button>
              </div>

              <div className="grid grid-cols-7">
                {["S", "M", "T", "W", "T", "F", "S"].map((label, index) => (
                  <span
                    key={`${label}${index}`}
                    aria-hidden
                    className="py-2 text-center text-[10px] font-bold text-muted"
                  >
                    {label}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-y-1">
                {Array.from({ length: calendar[0]?.getDay() ?? 0 }).map((_, index) => (
                  <span key={`blank-${index}`} className="h-[52px]" />
                ))}
                {calendar.map((day) => {
                  const key = iso(day);
                  const state = stateOf(key);
                  const off = key < iso(new Date()) || state === "full" || state === "closed";
                  const selected = selectedDate === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={off}
                      aria-pressed={selected}
                      aria-label={`${longDate(key)} — ${state}`}
                      onClick={() => setSelectedDate(key)}
                      className={cn(
                        "flex h-[52px] flex-col items-center justify-center rounded-field transition",
                        selected ? "bg-ink" : off ? "cursor-not-allowed" : "hover:bg-tint",
                      )}
                    >
                      <span
                        className={cn(
                          "text-caption font-bold",
                          selected ? "text-surface" : off ? "text-muted" : "text-ink",
                        )}
                      >
                        {day.getDate()}
                      </span>
                      <span className={cn("mt-1 size-[5px] rounded-full", DAY_DOT[state])} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      ) : null}

      {step === "time" ? (
        <>
          <p className="text-[10px] leading-[14px] font-bold tracking-[1.8px] text-primary uppercase">
            Choose a time
          </p>
          <h1 className="mt-1 text-page text-ink">
            {selectedDate ? longDate(selectedDate) : "Pick a day first"}
          </h1>

          {!slotsLoading && availableSlots > 0 && availableSlots <= 2 ? (
            <p className="mt-6 flex items-center gap-2 rounded-field bg-raised p-3">
              <Sparkles aria-hidden className="size-[18px] shrink-0 text-warning" />
              <span className="text-caption font-bold text-ink">
                Only {availableSlots} {availableSlots === 1 ? "slot" : "slots"} remaining
              </span>
            </p>
          ) : null}

          <p className="mt-8 text-[10px] leading-[14px] font-bold tracking-[1.4px] text-muted uppercase">
            Available times
          </p>

          {slotsLoading ? (
            <div className="mt-3 flex flex-col gap-3">
              <Skeleton className="h-[52px] w-full rounded-field" />
              <Skeleton className="h-[52px] w-full rounded-field" />
            </div>
          ) : slotsError ? (
            <div className="mt-3 flex flex-col items-center gap-1 rounded-card bg-surface p-8 text-center shadow-card">
              <CalendarDays aria-hidden className="size-6 text-primary" />
              <p className="mt-1 text-title text-ink">We couldn’t load times</p>
              <p className="text-caption text-muted">Check your connection and try again.</p>
              <button
                type="button"
                onClick={() => void loadSlots(selectedDate)}
                className="mt-3 rounded-field bg-raised px-4 py-2 text-caption font-bold text-ink"
              >
                Try again
              </button>
            </div>
          ) : slots.length === 0 ? (
            <div className="mt-3 flex flex-col items-center gap-1 rounded-card bg-surface p-8 text-center shadow-card">
              <CalendarDays aria-hidden className="size-6 text-primary" />
              <p className="mt-1 text-title text-ink">This day filled up</p>
              <p className="text-caption text-muted">
                Go back and choose another day — we’ll show only times that are ready to book.
              </p>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-3">
              {slots.map((slot) => {
                const selected = selectedTime === slot.time;
                return (
                  <button
                    key={slot.time}
                    type="button"
                    disabled={!slot.available}
                    aria-pressed={selected}
                    aria-label={`${slot.time}${slot.available ? "" : `, ${slot.reason ?? "unavailable"}`}`}
                    onClick={() => setSelectedTime(slot.time)}
                    className={cn(
                      "relative flex h-[62px] items-center justify-center overflow-hidden rounded-field transition",
                      !slot.available
                        ? "bg-raised"
                        : selected
                          ? "bg-ink"
                          : "bg-surface shadow-card active:scale-[.99]",
                    )}
                  >
                    <span
                      className={cn(
                        "text-body font-medium",
                        !slot.available ? "text-muted" : selected ? "text-surface" : "text-ink",
                      )}
                    >
                      {formatTime12(slot.time)}
                    </span>
                    {!slot.available ? (
                      <span className="absolute inset-0 flex items-center justify-center bg-surface/55 backdrop-blur-[3px]">
                        <span className="rounded-full bg-raised px-3 py-1.5 text-[10px] font-bold tracking-[0.8px] text-muted uppercase">
                          {slot.reason ?? "Unavailable"}
                        </span>
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : null}

      {step === "summary" ? (
        <>
          <p className="text-[10px] leading-[14px] font-bold tracking-[1.8px] text-primary uppercase">
            One last look
          </p>
          <h1 className="mt-1 text-page text-ink">Your appointment</h1>

          <div className="mt-6 flex flex-col gap-2 rounded-card bg-surface p-5 shadow-card">
            <h2 className="mb-1 text-section text-ink">{service.name}</h2>
            <Info icon={<CalendarDays aria-hidden className="size-[18px]" />}>
              {selectedDate ? longDate(selectedDate) : "Choose a day"}
            </Info>
            <Info icon={<Clock aria-hidden className="size-[18px]" />}>
              {formatTime12(selectedTime)} · {duration(service.durationMinutes)}
            </Info>

            {fulfilment.offersMobile ? (
              <div className="mt-1 flex flex-col gap-2">
                <VisitChoice
                  icon={<Store aria-hidden className="size-5" />}
                  title="Visit the professional"
                  detail={fulfilment.businessAddress ?? "Business location"}
                  selected={!mobileService}
                  onSelect={() => setMobileService(false)}
                />
                <VisitChoice
                  icon={<Home aria-hidden className="size-5" />}
                  title="Home Service"
                  detail={`Travel fee · ${money(fulfilment.travelFee)}`}
                  selected={mobileService}
                  onSelect={() => setMobileService(true)}
                />
              </div>
            ) : (
              <Info icon={<MapPin aria-hidden className="size-[18px]" />}>
                {fulfilment.businessAddress ?? "Professional’s location"}
              </Info>
            )}
          </div>

          <div className="mt-4 flex flex-col gap-3 rounded-card bg-tint p-4">
            <Price label="Service price" value={money(snapshot ? Number(snapshot.price) : service.price)} />
            {(!snapshot || snapshot.sheree_fee_amount !== null) && <Price label={snapshot ? "Sheree service fee" : feeLabel(pricing.config, totals.capped)} value={money(fee)} />}
            {mobileService ? (
              <Price label="Professional travel fee" value={money(selectedTravelFee)} />
            ) : null}
            <Price
              label="Appointment total"
              value={money(snapshot ? Number(snapshot.customer_total ?? snapshot.price) : toCedis(totals.total) + selectedTravelFee)}
              strong
            />
            <Price
              label={snapshot ? "Amount due now" : "Deposit due now (40% + service fee)"}
              value={money(deposit)}
            />
            <Price
              label="Balance after your appointment"
              value={money(snapshot ? Number(snapshot.balance_amount) : toCedis(totals.balance))}
            />
          </div>

          {guest ? (
            <GuestDetailsCard
              name={guestName}
              phone={guestPhone}
              onName={setGuestName}
              onPhone={setGuestPhone}
              nameError={guestTouched && !guestNameValid ? "Enter your name" : ""}
              phoneError={guestTouched && !guestPhoneValid ? "Enter a phone number we can WhatsApp, e.g. 024 123 4567" : ""}
              locked={Boolean(bookingId)}
            />
          ) : null}

          <Textarea
            aria-label="Notes for your professional"
            placeholder="Anything your professional should know? (optional)"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="mt-4 rounded-field"
          />

          <p className="mt-4 flex items-start gap-2">
            <ShieldCheck aria-hidden className="size-5 shrink-0 text-success" />
            <span className="flex-1 text-caption text-muted">
              Free cancellation up to 24 hours before. Your deposit and Sheree service fee are securely processed by Paystack.
            </span>
          </p>
        </>
      ) : null}

      {/* Clears the pinned CTA and the tab bar beneath it. */}
      <div className="h-28" aria-hidden />

      <div className="fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-40 md:bottom-6">
        <div className="mx-auto w-full max-w-[520px] px-4 md:max-w-3xl md:px-8">
          <button
            type="button"
            disabled={ctaDisabled}
            onClick={() => {
              if (step === "date") {
                void loadSlots(selectedDate);
                setStep("time");
                return;
              }
              if (step === "time") {
                setStep("summary");
                return;
              }
              void confirm();
            }}
            className={cn(
              "flex min-h-14 w-full items-center justify-center rounded-panel bg-primary text-body font-medium text-surface transition active:scale-[.99]",
              ctaDisabled && "opacity-40",
            )}
          >
            {saving ? (
              <Spinner className="[&>svg]:text-surface" label="Processing" />
            ) : step === "summary" ? (
              deposit > 0 ? (
                `Pay ${money(deposit)} now`
              ) : (
                "Book without deposit"
              )
            ) : (
              "Continue"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Who's booking, when nobody is signed in. Updates go to this number on WhatsApp. */
function GuestDetailsCard({
  name,
  phone,
  onName,
  onPhone,
  nameError,
  phoneError,
  locked,
}: {
  name: string;
  phone: string;
  onName: (value: string) => void;
  onPhone: (value: string) => void;
  nameError: string;
  phoneError: string;
  /** The slot is already held under these details. */
  locked: boolean;
}) {
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card">
      <div>
        <h2 className="text-section text-ink">Your details</h2>
        <p className="mt-1 flex items-start gap-2 text-caption text-muted">
          <MessageCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
          No account needed. We’ll send your booking confirmation and any updates on WhatsApp.
        </p>
      </div>
      <Input
        label="Your name"
        autoComplete="name"
        maxLength={60}
        value={name}
        disabled={locked}
        onChange={(event) => onName(event.target.value)}
        error={nameError}
      />
      <Input
        label="WhatsApp number"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        placeholder="024 123 4567"
        maxLength={30}
        value={phone}
        disabled={locked}
        onChange={(event) => onPhone(event.target.value)}
        error={phoneError}
      />
    </div>
  );
}

function Info({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-center gap-3">
      <span className="shrink-0 text-primary">{icon}</span>
      <span className="flex-1 text-caption text-muted">{children}</span>
    </p>
  );
}

function Price({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <p className="flex justify-between gap-3">
      <span className={cn("text-caption text-muted", strong && "font-bold text-ink")}>{label}</span>
      <span className={cn("text-caption text-ink", strong && "font-bold")}>{value}</span>
    </p>
  );
}

function VisitChoice({
  icon,
  title,
  detail,
  selected,
  onSelect,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex min-h-[70px] items-center gap-3 rounded-field border p-3 text-left transition",
        selected ? "border-primary bg-tint" : "border-line bg-surface",
      )}
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-field",
          selected ? "bg-primary text-surface" : "bg-tint text-primary",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-ink">{title}</span>
        <span className="mt-0.5 block truncate text-caption text-muted">{detail}</span>
      </span>
      <span
        className={cn(
          "flex size-[21px] shrink-0 items-center justify-center rounded-full border-2",
          selected ? "border-primary bg-primary text-surface" : "border-line",
        )}
      >
        {selected ? <Check aria-hidden className="size-3" /> : null}
      </span>
    </button>
  );
}

function ConfirmedScreen({
  bookingReference,
  status,
  serviceName,
  professionalName,
  date,
  time,
  deposit,
  depositRequired,
  guestPhone,
  professionalId,
}: {
  bookingReference: string;
  status: "requested" | "confirmed";
  serviceName: string;
  professionalName: string;
  date: string;
  time: string;
  deposit: number;
  depositRequired: boolean;
  /** Set for a guest booking: where the WhatsApp updates go. */
  guestPhone?: string;
  professionalId: string;
}) {
  const { money } = usePricing();
  const router = useRouter();

  return (
    <div className="flex min-h-[calc(100dvh-190px)] flex-col items-center pb-4 text-center">
      <span className="relative flex size-[102px] items-center justify-center rounded-full bg-tint">
        <span className="flex size-[68px] items-center justify-center rounded-full bg-success text-surface">
          <Check aria-hidden className="size-8" />
        </span>
        <Sparkles aria-hidden className="absolute top-1 right-0.5 size-4 text-primary" />
      </span>

      <p className="mt-6 text-[10px] leading-[14px] font-bold tracking-[1.8px] text-primary uppercase">
        {status === "requested" ? "Request sent" : "Booking confirmed"}
      </p>
      <h1 className="mt-1 text-[34px] leading-[41px] font-bold text-ink">
        {status === "requested" ? "Your request is on its way" : "You’re officially booked"}
      </h1>
      <p className="mt-3 max-w-[340px] text-body text-muted">
        {status === "requested"
          ? `${professionalName} will review it shortly.`
          : `Everything is set with ${professionalName}.`}
      </p>

      <div className="mt-8 flex w-full items-center gap-4 rounded-card border border-line bg-tint p-4 text-left">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-field bg-surface">
          <CalendarDays aria-hidden className="size-5 text-primary" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[9px] leading-[14px] font-bold tracking-[1.4px] text-muted uppercase">
            Your appointment
          </span>
          <span className="mt-0.5 block text-body font-medium text-ink">
            {date ? longDate(date) : ""}
          </span>
          <span className="mt-0.5 block text-caption text-muted">
            {formatTime12(time)} · {serviceName}
          </span>
        </span>
      </div>

      <div className="my-6 w-full rounded-card bg-surface p-5 text-left shadow-card">
        <div className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-[9px] leading-[14px] font-bold tracking-[1.4px] text-muted uppercase">
              {depositRequired ? "Deposit paid" : "Deposit"}
            </span>
            <span className="mt-1 block text-[30px] leading-[38px] font-bold text-ink">
              {depositRequired ? money(deposit) : "Not required"}
            </span>
          </span>
          <span className="flex items-center gap-1 rounded-full bg-success-surface px-3 py-1.5">
            <Check aria-hidden className="size-3.5 text-success" />
            <span className="text-caption text-success">
              {depositRequired ? "Paid" : "Skipped"}
            </span>
          </span>
        </div>

        <div className="my-4 h-px bg-line" />

        <div className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-[9px] leading-[14px] font-bold tracking-[1.4px] text-muted uppercase">
              Sheree booking code
            </span>
            <span className="mt-1 block text-title text-ink">{bookingReference}</span>
          </span>
          <Ticket aria-hidden className="size-[22px] text-primary" />
        </div>
      </div>

      {guestPhone ? (
        <p className="flex items-start justify-center gap-2 text-left">
          <MessageCircle aria-hidden className="mt-0.5 size-[17px] shrink-0 text-success" />
          <span className="text-caption text-muted">
            We’ll message you on WhatsApp at {guestPhone} with your confirmation and any updates. Need to
            change something? Just reply there.
          </span>
        </p>
      ) : (
        <p className="flex items-center justify-center gap-2">
          <ArrowRight aria-hidden className="size-[17px] text-primary" />
          <span className="text-caption text-muted">We’ll remind you before your appointment</span>
        </p>
      )}

      {guestPhone ? (
        <div className="mt-auto flex w-full flex-col items-center gap-1 pt-4">
          <button
            type="button"
            onClick={() => router.replace(`/professional/${encodeURIComponent(professionalId)}`)}
            className="flex h-[58px] w-full items-center justify-center rounded-panel bg-ink px-3 text-body font-bold text-surface transition active:scale-[.99]"
          >
            Back to {professionalName}
          </button>
        </div>
      ) : (
      <div className="mt-auto flex w-full flex-col items-center gap-1 pt-4">
        <button
          type="button"
          onClick={() => router.replace("/bookings")}
          className="flex h-[58px] w-full items-center gap-3 rounded-panel bg-ink px-3 text-surface transition active:scale-[.99]"
        >
          <span className="flex size-[38px] shrink-0 items-center justify-center rounded-field bg-surface text-primary">
            <CalendarDays aria-hidden className="size-[18px]" />
          </span>
          <span className="flex-1 text-left text-body font-bold">View my bookings</span>
          <ArrowRight aria-hidden className="size-5" />
        </button>
        <button
          type="button"
          onClick={() => router.replace("/home")}
          className="mt-3 text-body text-muted transition hover:text-ink"
        >
          Back to Discover
        </button>
      </div>
      )}
    </div>
  );
}
