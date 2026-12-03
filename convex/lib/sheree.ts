/**
 * Server-to-server access to the Sheree database, through the Sheree API's
 * internal Convex routes (`sheree-backend`, `/v1/internal/convex/*`).
 *
 * Messaging owns conversations, messages and price cards, but bookings,
 * profiles, services and notifications stay in Postgres. This module is how
 * Convex reaches them, with a shared secret, so *no* trust is placed in
 * anything the client sends. Every value read here is re-checked against the
 * caller's identity before it is used.
 *
 * Required Convex deployment env vars:
 *   SHEREE_API_URL           API base URL, no /v1 and no trailing slash
 *   SHEREE_INTERNAL_SECRET   same value as CONVEX_INTERNAL_SECRET on the API
 */

import { serviceUnavailable } from "./errors";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw serviceUnavailable(`${name} is not set on this Convex deployment`);
  }
  return value;
}

/** One call to an internal route. Throws `serviceUnavailable` on any non-2xx. */
async function internal<T>(
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  what: string,
  body?: unknown,
): Promise<T> {
  const base = requireEnv("SHEREE_API_URL").trim().replace(/\/+$/, "");
  const response = await fetch(`${base}/v1/internal/convex${path}`, {
    method,
    headers: {
      "x-convex-internal-secret": requireEnv("SHEREE_INTERNAL_SECRET"),
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw serviceUnavailable(`${what} failed (${response.status})`);
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

const segment = (value: string) => encodeURIComponent(value);

/**
 * Both identities of one account, kept separate.
 *
 * A user who owns a professional profile still has a personal name and avatar —
 * those are what the other side of a conversation must see when this account is
 * the *customer*. Collapsing them into one field is what made customers who own
 * a business render under their business name.
 */
export type ProfileSnapshot = {
  userId: string;
  /** Personal/customer-facing name (`users.username`). Never a business name. */
  username: string;
  /** Personal avatar (`users.avatar_url`). */
  personalAvatarUrl: string | null;
  /** Business name from the professional profile, or null when there is none. */
  professionalName: string | null;
  /** Professional profile photo, or null when there is no professional profile. */
  professionalAvatarUrl: string | null;
  /** Account-level role: informational, never the conversation role. */
  role: "customer" | "professional";
};

export type BookingSnapshot = {
  id: string;
  customerId: string;
  professionalProfileId: string;
  professionalUserId: string | null;
  serviceId: string | null;
  serviceName: string;
  startsAt: string;
  endsAt: string;
  status: string;
  paymentStatus: string;
  price: number;
  priceCardId: string | null;
};

/**
 * Whether this Sheree user owns a live (non-deleted) professional profile.
 *
 * Thread creation is gated on this, so a client cannot open a conversation —
 * and trigger pushes — against an arbitrary id. A malformed id is simply not
 * a professional.
 */
export async function fetchHasProfessionalProfile(userId: string): Promise<boolean> {
  const result = await internal<{ is_professional: boolean }>(
    "GET",
    `/professionals/${segment(userId)}`,
    "Professional check",
  );
  return result.is_professional === true;
}

/**
 * Resolves an inspo post that a conversation was started from. Returns the post
 * image and the owning user so the caller can confirm the post belongs to the
 * peer, or null when the post does not exist or is not published.
 */
export async function fetchPostOrigin(
  postId: string,
): Promise<{ imageUrl: string | null; ownerUserId: string | null } | null> {
  const { post } = await internal<{
    post: { image_url: string | null; owner_user_id: string | null } | null;
  }>("GET", `/posts/${segment(postId)}/origin`, "Post lookup");
  return post ? { imageUrl: post.image_url ?? null, ownerUserId: post.owner_user_id ?? null } : null;
}

/**
 * Reads the identity fields messaging renders in the thread header and list.
 *
 * Both identities are returned, and neither is chosen here: which one is shown
 * depends on the role the account occupies in the conversation being rendered
 * (see `lib/roles.ts`). Postgres stays the source of truth for both.
 */
export async function fetchProfileSnapshots(
  externalIds: string[],
): Promise<ProfileSnapshot[]> {
  if (externalIds.length === 0) return [];
  const rows: Array<{
    id: string;
    username: string | null;
    avatar_url: string | null;
    role: "customer" | "professional" | null;
    business_name: string | null;
    display_name: string | null;
    profile_photo_url: string | null;
  }> = [];
  // The route takes up to 100 accounts per call.
  for (let i = 0; i < externalIds.length; i += 100) {
    const { items } = await internal<{ items: typeof rows }>(
      "POST",
      "/profile-snapshots",
      "Profile lookup",
      { user_ids: externalIds.slice(i, i + 100) },
    );
    rows.push(...items);
  }

  return rows.map((row) => {
    const username = row.username ?? "Sheree member";
    // A business name is preferred for the professional identity, falling back
    // to the professional profile's personal display name.
    const professionalName = row.business_name?.trim() || row.display_name?.trim() || null;
    return {
      userId: row.id,
      username,
      personalAvatarUrl: row.avatar_url ?? null,
      professionalName,
      professionalAvatarUrl: row.profile_photo_url ?? null,
      role: row.role === "professional" ? "professional" : "customer",
    };
  });
}

/**
 * Reads a single booking, including the professional profile → account hop
 * needed to prove *who* the professional is for this specific booking. That
 * relationship — not the global role on anyone's account — is what decides who
 * is the customer and who is the provider.
 */
export async function fetchBooking(bookingId: string): Promise<BookingSnapshot | null> {
  const { booking: row } = await internal<{
    booking: {
      id: string;
      customer_id: string;
      professional_id: string;
      professional_user_id: string | null;
      service_id: string | null;
      service_name: string;
      starts_at: string;
      ends_at: string;
      status: string;
      payment_status: string;
      price: number | string;
      price_card_id: string | null;
    } | null;
  }>("GET", `/bookings/${segment(bookingId)}`, "Booking lookup");
  if (!row) return null;
  return {
    id: row.id,
    customerId: row.customer_id,
    professionalProfileId: row.professional_id,
    professionalUserId: row.professional_user_id ?? null,
    serviceId: row.service_id,
    serviceName: row.service_name,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status,
    paymentStatus: row.payment_status,
    price: Number(row.price ?? 0),
    priceCardId: row.price_card_id,
  };
}

/**
 * Delivers a message notification through Sheree's existing pipeline: the API
 * calls `notify_user`, which writes the in-app notification row and pushes to
 * the recipient's devices, gated by their message-notification preference.
 */
export async function sendMessageNotification(input: {
  recipientId: string;
  conversationId: string;
  senderName: string;
  preview: string;
}): Promise<void> {
  await internal<void>("POST", "/message-notifications", "Notification dispatch", {
    recipient_id: input.recipientId,
    conversation_id: input.conversationId,
    sender_name: input.senderName,
    preview: input.preview,
  });
}

/**
 * Mirrors a price card into Postgres.
 *
 * This is what makes the agreed price trustworthy on the booking side: the
 * reservation reads this row rather than accepting a price from the client, so
 * a tampered app cannot book a GH₵220 proposal for GH₵1.
 */
export type PlatformPriceCardInput = {
  id: string;
  conversationRef: string;
  professionalUserId: string;
  customerUserId: string;
  serviceName: string;
  description: string | null;
  price: number;
  currency: string;
  durationMinutes: number;
  status: string;
  expiresAt: number | null;
};

export async function upsertConversationPriceCard(
  input: PlatformPriceCardInput,
): Promise<void> {
  await internal<void>("PUT", `/price-cards/${segment(input.id)}`, "Price card publish", {
    conversation_ref: input.conversationRef,
    professional_user_id: input.professionalUserId,
    customer_user_id: input.customerUserId,
    service_name: input.serviceName,
    description: input.description,
    price: input.price,
    currency: input.currency,
    duration_minutes: input.durationMinutes,
    status: input.status,
    expires_at: input.expiresAt === null ? null : new Date(input.expiresAt).toISOString(),
  });
}

export async function updateConversationPriceCardStatus(input: {
  id: string;
  status: string;
  bookingId: string | null;
}): Promise<void> {
  await internal<void>("PATCH", `/price-cards/${segment(input.id)}`, "Price card status update", {
    status: input.status,
    booking_id: input.bookingId,
  });
}

