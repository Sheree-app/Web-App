import { api, isApiError } from "@/lib/api";
import { withServerMessage } from "@/lib/errors";
import { BookingAvailabilityError, type BookingFlowStatus, type BookingSnapshot, type PaystackSession } from "./api";

/**
 * Booking without an account (`POST /v1/guest/bookings`, sheree-backend
 * src/guest). Someone who opens a professional's shared link on the web and
 * isn't signed in books with a name and phone number; the Sheree team sends
 * them their booking updates on WhatsApp.
 *
 * Reserving returns a `guest_token` that only works for that booking. It is
 * kept in localStorage (with what the confirmation screens show) so the
 * Paystack return page, in the same browser, can confirm the payment.
 */

const SESSION_PREFIX = "sheree:guest-booking:";
const DETAILS_KEY = "sheree:guest-details";

/** Codes the reservation SQL raises when a time can't be booked. */
const AVAILABILITY_CODES = new Set([
  "notice_required",
  "outside_booking_window",
  "slot_unavailable",
  "professional_unavailable",
]);

export type GuestDetails = { name: string; phone: string };

/** What the return page needs to describe and confirm a guest booking. */
export type GuestBookingSession = {
  bookingId: string;
  token: string;
  name: string;
  phone: string;
  professionalKey: string;
  professionalName: string;
  serviceName: string;
  date: string;
  time: string;
  reference: string;
  status: "requested" | "confirmed";
  dueNow: number;
  savedAt: number;
};

/** A day: the token itself lasts 24 hours. */
const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function saveGuestBooking(session: Omit<GuestBookingSession, "savedAt">) {
  const store = storage();
  if (!store) return;
  // Only the latest few: a guest rarely has more than one in flight.
  for (let i = store.length - 1; i >= 0; i--) {
    const key = store.key(i);
    if (!key?.startsWith(SESSION_PREFIX)) continue;
    const saved = readSession(key);
    if (!saved || Date.now() - saved.savedAt > SESSION_MAX_AGE_MS) store.removeItem(key);
  }
  store.setItem(SESSION_PREFIX + session.bookingId, JSON.stringify({ ...session, savedAt: Date.now() }));
}

function readSession(key: string): GuestBookingSession | null {
  try {
    const raw = storage()?.getItem(key);
    return raw ? (JSON.parse(raw) as GuestBookingSession) : null;
  } catch {
    return null;
  }
}

export function guestBooking(bookingId: string): GuestBookingSession | null {
  const saved = readSession(SESSION_PREFIX + bookingId);
  if (!saved || Date.now() - saved.savedAt > SESSION_MAX_AGE_MS) return null;
  return saved;
}

export function updateGuestBooking(bookingId: string, patch: Partial<GuestBookingSession>) {
  const saved = guestBooking(bookingId);
  if (saved) saveGuestBooking({ ...saved, ...patch });
}

/** The name and number the guest used last time, to fill the form in. */
export function savedGuestDetails(): GuestDetails {
  try {
    const raw = storage()?.getItem(DETAILS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<GuestDetails>) : {};
    return { name: parsed.name ?? "", phone: parsed.phone ?? "" };
  } catch {
    return { name: "", phone: "" };
  }
}

export function rememberGuestDetails(details: GuestDetails) {
  storage()?.setItem(DETAILS_KEY, JSON.stringify(details));
}

/**
 * A quick check before sending; the server has the real rule (Ghana numbers,
 * or any international number starting with +).
 */
export function looksLikePhone(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (!/^[+\d\s().-]+$/.test(value.trim())) return false;
  return value.trim().startsWith("+") ? digits.length >= 8 && digits.length <= 15 : digits.length >= 9 && digits.length <= 14;
}

type ReservedRow = {
  booking: {
    id: string;
    booking_reference: string;
    status: BookingFlowStatus;
    payment_status: string;
    price: number;
    deposit_amount: number;
    balance_amount: number;
    sheree_fee_amount: number | null;
    customer_total: number | null;
  };
  guest_token: string;
};

export async function reserveGuestBooking(input: {
  serviceId: string;
  startsAt: string;
  notes?: string;
  mobileService: boolean;
  name: string;
  phone: string;
}) {
  try {
    const row = await api.post<ReservedRow>("/v1/guest/bookings", {
      auth: "none",
      body: {
        service_id: input.serviceId,
        starts_at: input.startsAt,
        notes: input.notes || null,
        mobile_service: input.mobileService,
        name: input.name,
        phone: input.phone,
      },
    });
    const b = row.booking;
    const snapshot: BookingSnapshot = {
      price: Number(b.price),
      deposit_amount: Number(b.deposit_amount),
      balance_amount: Number(b.balance_amount),
      sheree_fee_amount: b.sheree_fee_amount == null ? null : Number(b.sheree_fee_amount),
      customer_total: b.customer_total == null ? null : Number(b.customer_total),
      currency: "GHS",
    };
    return {
      snapshot,
      id: b.id,
      status: b.status,
      reference: b.booking_reference,
      paid: b.payment_status === "paid",
      token: row.guest_token,
    };
  } catch (error) {
    if (isApiError(error) && AVAILABILITY_CODES.has(error.code)) throw new BookingAvailabilityError(error.message);
    throw withServerMessage(error);
  }
}

const path = (bookingId: string) => `/v1/guest/bookings/${encodeURIComponent(bookingId)}`;

/** Where Paystack sends the guest back (kept by the server only on https://sheree.world). */
const callbackUrl = (bookingId: string) =>
  typeof window === "undefined"
    ? undefined
    : `${window.location.origin}/booking/return?bookingId=${encodeURIComponent(bookingId)}&guest=1`;

export async function initializeGuestDeposit(bookingId: string, token: string): Promise<PaystackSession> {
  let data: Partial<PaystackSession> & { paid?: boolean };
  try {
    data = await api.post<Partial<PaystackSession> & { paid?: boolean }>(`${path(bookingId)}/checkout`, {
      auth: "none",
      body: { guest_token: token, callback_url: callbackUrl(bookingId) },
    });
  } catch (error) {
    throw withServerMessage(error);
  }
  return {
    accessCode: data.accessCode ?? "",
    authorizationUrl: data.authorizationUrl ?? "",
    reference: data.reference ?? "",
    paid: Boolean(data.paid),
    amount: typeof data.amount === "number" ? data.amount : null,
    depositAmount: typeof data.depositAmount === "number" ? data.depositAmount : null,
    shereeFee: typeof data.shereeFee === "number" ? data.shereeFee : null,
  };
}

export async function verifyGuestDeposit(bookingId: string, reference: string, token: string) {
  try {
    const data = await api.post<{ paid: boolean }>(`${path(bookingId)}/verify-payment`, {
      auth: "none",
      body: { guest_token: token, reference },
    });
    return Boolean(data.paid);
  } catch (error) {
    throw withServerMessage(error);
  }
}

export async function releaseGuestBooking(bookingId: string, token: string) {
  await api.post<{ released: boolean }>(`${path(bookingId)}/release`, {
    auth: "none",
    body: { guest_token: token },
  });
}

/** The booking's current status, e.g. after a zero-amount checkout promoted it. */
export async function fetchGuestBookingStatus(bookingId: string, token: string): Promise<BookingFlowStatus> {
  const row = await api.post<{ status: BookingFlowStatus }>(`${path(bookingId)}/details`, {
    auth: "none",
    body: { guest_token: token },
  });
  return row.status;
}
