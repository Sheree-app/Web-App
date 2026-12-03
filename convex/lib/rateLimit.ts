import type { MutationCtx } from "../_generated/server";

/**
 * Fixed-window rate limiter backed by the `rateLimits` table.
 *
 * One row per key. A window opens on the first hit and resets once `windowMs`
 * has passed; hits beyond `limit` inside a window are refused. Because this runs
 * inside a mutation, the read-modify-write is serialised by Convex and a refused
 * caller never half-writes.
 *
 * Returns true when the hit is allowed (and counted), false when it is over the
 * limit.
 */
export async function consumeRateLimit(
  ctx: MutationCtx,
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): Promise<boolean> {
  const row = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();

  if (!row) {
    await ctx.db.insert("rateLimits", { key, windowStart: now, count: 1 });
    return true;
  }
  if (now - row.windowStart >= windowMs) {
    await ctx.db.patch(row._id, { windowStart: now, count: 1 });
    return true;
  }
  if (row.count >= limit) return false;
  await ctx.db.patch(row._id, { count: row.count + 1 });
  return true;
}

/** Per-sender cap on outgoing messages (text, image, voice and price cards). */
export const MESSAGE_LIMIT = 30;
export const MESSAGE_WINDOW_MS = 60_000;
/** At most one push per sender per thread in this window. */
export const PUSH_LIMIT = 1;
export const PUSH_WINDOW_MS = 30_000;

