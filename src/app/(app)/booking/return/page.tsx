"use client";

import { ButtonLink, Spinner, SuccessScreen } from "@/components/ui";
import { AppPromoStrip } from "@/features/app-promo/AppPromo";
import { verifyDeposit, releaseUnpaidBooking } from "@/features/booking/api";
import {
  guestBooking,
  releaseGuestBooking,
  verifyGuestDeposit,
  type GuestBookingSession,
} from "@/features/booking/guest";
import { formatTime12 } from "@/features/booking/time-format";
import { userMessage } from "@/lib/errors";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Where Paystack sends the customer back.
 *
 * Paystack appends `reference`, and we pass `bookingId` through the callback URL.
 * Verification happens server-side (the API talks to Paystack), so this
 * page never trusts the query string for anything but identifiers.
 *
 * `guest=1` marks a guest booking (features/booking/guest.ts): it is confirmed
 * with the guest token this browser saved when reserving, and its updates go
 * out on WhatsApp instead of the Bookings tab.
 */
export default function BookingReturnPage() {
  const searchParams = useSearchParams();
  const bookingId = searchParams.get("bookingId") ?? "";
  const reference = searchParams.get("reference") ?? searchParams.get("trxref") ?? "";
  const isGuest = searchParams.get("guest") === "1";
  const [guest, setGuest] = useState<GuestBookingSession | null>(null);

  const [state, setState] = useState<"checking" | "paid" | "failed">("checking");
  const [message, setMessage] = useState("");
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    if (isGuest) {
      const saved = bookingId ? guestBooking(bookingId) : null;
      setGuest(saved);
      if (!saved || !reference) {
        // Another browser, or no reference: Paystack's webhook still settles a
        // real payment, and the team messages the guest either way.
        setState("failed");
        setMessage(
          "We couldn’t check this payment from here. If you paid, your booking is confirmed automatically and we’ll message you on WhatsApp.",
        );
        return;
      }
      verifyGuestDeposit(bookingId, reference, saved.token)
        .then(async (paid) => {
          if (paid) {
            setState("paid");
            return;
          }
          await releaseGuestBooking(bookingId, saved.token).catch(() => undefined);
          setState("failed");
          setMessage("That payment didn’t complete, so the slot was released. Nothing was charged.");
        })
        .catch((cause: unknown) => {
          setState("failed");
          setMessage(
            userMessage(
              cause,
              "We couldn’t confirm the payment just now. If you paid, it will confirm shortly and we’ll message you on WhatsApp.",
              "booking.verify",
            ),
          );
        });
      return;
    }

    if (!bookingId || !reference) {
      setState("failed");
      setMessage("We didn’t get a payment reference back. Open your bookings to check the status.");
      return;
    }

    verifyDeposit(bookingId, reference)
      .then(async (paid) => {
        if (paid) {
          setState("paid");
          return;
        }
        // Unpaid: release the slot so someone else can take it.
        await releaseUnpaidBooking(bookingId).catch(() => undefined);
        setState("failed");
        setMessage("That payment didn’t complete, so the slot was released. Nothing was charged.");
      })
      .catch((cause: unknown) => {
        setState("failed");
        // Refunds and mismatches come back with their own copy (late_payment_refunded, ...).
        setMessage(
          userMessage(
            cause,
            "We couldn’t confirm the payment just now. Check your bookings in a moment — the slot is held briefly.",
            "booking.verify",
          ),
        );
      });
  }, [bookingId, isGuest, reference]);

  if (state === "checking") {
    return (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3">
        <Spinner label="Confirming your deposit" />
        <p className="text-caption text-muted">Confirming your deposit…</p>
      </div>
    );
  }

  if (state === "paid" && isGuest) {
    const when = guest
      ? `${new Date(`${guest.date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} at ${formatTime12(guest.time)}`
      : "";
    return (
      <>
        <SuccessScreen
          title={guest?.status === "requested" ? "Your request is on its way." : "You’re booked."}
          message={
            guest
              ? `${guest.serviceName} with ${guest.professionalName}, ${when}. Booking code ${guest.reference}. We’ll message you on WhatsApp at ${guest.phone} with your confirmation and any updates.`
              : "Your deposit is paid. We’ll message you on WhatsApp with your confirmation."
          }
          actionLabel={guest ? `Back to ${guest.professionalName}` : "Done"}
          actionHref={guest ? `/professional/${encodeURIComponent(guest.professionalKey)}` : "/"}
        />
        <AppPromoStrip
          className="mx-auto mt-2 w-full max-w-md"
          title="Book faster next time"
          body="Get the Sheree app to see your bookings, get reminders and message your beautician."
        />
      </>
    );
  }

  if (state === "paid") {
    return (
      <>
        <SuccessScreen
          title="You’re booked."
          message="Your deposit is paid and the appointment is on their calendar. You’ll find everything under Bookings."
          actionLabel="See my bookings"
          actionHref="/bookings"
        />
        <AppPromoStrip
          className="mx-auto mt-2 w-full max-w-md"
          title="We’ll remind you before you go"
          body="Get the app for a nudge before your appointment and a message the moment anything changes."
        />
      </>
    );
  }

  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-page text-ink">Payment not completed</h1>
      <p className="max-w-sm text-body text-muted">{message}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {isGuest ? (
          guest ? (
            <ButtonLink href={`/professional/${encodeURIComponent(guest.professionalKey)}`}>
              Back to {guest.professionalName}
            </ButtonLink>
          ) : null
        ) : (
          <ButtonLink href="/bookings">Check bookings</ButtonLink>
        )}
        <ButtonLink href="/explore" variant="secondary">
          Find someone else
        </ButtonLink>
      </div>
    </div>
  );
}
