import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";

/**
 * Conversation cleanup.
 *
 * The product intent is that a thread is a working space for one custom booking
 * rather than a permanent social inbox, but deleting is deliberately staged and
 * never touches the business record:
 *
 *   active → booked → settled → purge_eligible → contents removed
 *
 * What is deleted: message bodies, chat image objects, reply chains, receipts.
 * What is kept: the `conversations` tombstone (participants, booking id, when it
 * was cleaned) and every `priceCards` row, so a booking, payment, dispute or
 * moderation review can still be reconstructed. Bookings themselves live in
 * Postgres and are never touched from here.
 */

/** Grace period after a booking finishes before a thread becomes purgeable. */
const SETTLED_GRACE_MS = 30 * 24 * 3_600_000;
/** Extra delay between "eligible" and actually wiping contents. */
const PURGE_DELAY_MS = 7 * 24 * 3_600_000;

export const flagSettledForCleanup = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - SETTLED_GRACE_MS;
    const settled = await ctx.db
      .query("conversations")
      .withIndex("by_lifecycle_last_message", (q) => q.eq("lifecycle", "settled"))
      .take(200);

    let flagged = 0;
    for (const conversation of settled) {
      const archivedAt = conversation.archivedAt ?? conversation.updatedAt;
      if (archivedAt > cutoff) continue;
      await ctx.db.patch(conversation._id, {
        lifecycle: "purge_eligible",
        updatedAt: Date.now(),
      });
      flagged += 1;
    }
    return flagged;
  },
});

/** Conversations examined per run; the job reschedules itself while work remains. */
const PURGE_CONVERSATION_BATCH = 10;
/** Messages deleted per run across all conversations, to stay inside mutation limits. */
const PURGE_MESSAGE_BUDGET = 300;
/** Receipts / read cursors deleted per conversation per pass. */
const PURGE_AUX_BATCH = 200;

export const purgeEligible = internalMutation({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ purgedConversations: number; deletedMessages: number; deletedObjects: number }> => {
    const cutoff = Date.now() - PURGE_DELAY_MS;
    const eligible = await ctx.db
      .query("conversations")
      .withIndex("by_lifecycle_last_message", (q) => q.eq("lifecycle", "purge_eligible"))
      .take(PURGE_CONVERSATION_BATCH);

    let purgedConversations = 0;
    let deletedMessages = 0;
    let deletedObjects = 0;
    let budget = PURGE_MESSAGE_BUDGET;
    // Set when this run left anything undone, so the job continues on its own.
    let moreWork = eligible.length === PURGE_CONVERSATION_BATCH;

    for (const conversation of eligible) {
      const archivedAt = conversation.archivedAt ?? conversation.updatedAt;
      if (archivedAt > cutoff) continue;
      if (budget <= 0) {
        moreWork = true;
        break;
      }

      const messages = await ctx.db
        .query("messages")
        .withIndex("by_conversation_created", (q) =>
          q.eq("conversationId", conversation._id),
        )
        .take(budget);

      for (const message of messages) {
        if (message.attachmentId) {
          const attachment = await ctx.db.get(message.attachmentId);
          if (attachment) {
            try {
              await ctx.storage.delete(attachment.storageId);
              deletedObjects += 1;
            } catch {
              // The object may already be gone; the row still goes.
            }
            await ctx.db.delete(attachment._id);
          }
        }
        await ctx.db.delete(message._id);
        deletedMessages += 1;
      }
      budget -= messages.length;

      // Out of budget before the thread was empty: finish it on the next run.
      if (budget <= 0) {
        const remaining = await ctx.db
          .query("messages")
          .withIndex("by_conversation_created", (q) =>
            q.eq("conversationId", conversation._id),
          )
          .first();
        if (remaining) {
          moreWork = true;
          continue;
        }
      }

      // Receipts only exist to make sends idempotent; their messages are gone.
      // Every author's receipts go, not just the last sender's.
      const receipts = await ctx.db
        .query("sendReceipts")
        .withIndex("by_conversation", (q) => q.eq("conversationId", conversation._id))
        .take(PURGE_AUX_BATCH);
      for (const receipt of receipts) await ctx.db.delete(receipt._id);
      if (receipts.length === PURGE_AUX_BATCH) {
        moreWork = true;
        continue;
      }

      // Read cursors describe messages that no longer exist.
      for (const participantId of conversation.participantIds) {
        const state = await ctx.db
          .query("readStates")
          .withIndex("by_conversation_user", (q) =>
            q.eq("conversationId", conversation._id).eq("userId", participantId),
          )
          .unique();
        if (state) await ctx.db.delete(state._id);
      }

      // Soft tombstone: the thread is hidden from every list, but the numeric
      // link to the booking survives for audit. `purged` is terminal, so the
      // job never selects this row again.
      await ctx.db.patch(conversation._id, {
        lifecycle: "purged",
        messageCount: 0,
        lastMessagePreview: "This conversation has been closed",
        updatedAt: Date.now(),
      });
      purgedConversations += 1;
    }

    if (moreWork) {
      await ctx.scheduler.runAfter(0, internal.lifecycle.purgeEligible, {});
    }

    return { purgedConversations, deletedMessages, deletedObjects };
  },
});

/** Uploads that never became a message are deleted after this long. */
const ORPHAN_BLOB_AGE_MS = 24 * 3_600_000;
const ORPHAN_SCAN_BATCH = 100;

/**
 * Deletes storage blobs no attachment references. `generateUploadUrl` cannot be
 * bound to a caller, so abandoned or hostile uploads are swept here once they are
 * a day old. Walks `_storage` a page at a time and reschedules itself with the
 * cursor until the table is exhausted.
 */
export const deleteOrphanBlobs = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args): Promise<{ deleted: number; isDone: boolean }> => {
    const cutoff = Date.now() - ORPHAN_BLOB_AGE_MS;
    const page = await ctx.db.system
      .query("_storage")
      .paginate({ cursor: args.cursor ?? null, numItems: ORPHAN_SCAN_BATCH });

    let deleted = 0;
    for (const file of page.page) {
      if (file._creationTime > cutoff) continue;
      const referenced = await ctx.db
        .query("attachments")
        .withIndex("by_storage", (q) => q.eq("storageId", file._id))
        .first();
      if (referenced) continue;
      await ctx.storage.delete(file._id);
      deleted += 1;
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.lifecycle.deleteOrphanBlobs, {
        cursor: page.continueCursor,
      });
    }
    return { deleted, isDone: page.isDone };
  },
});

/** Rate-limit rows whose window ended long ago carry no information. */
const RATE_LIMIT_ROW_MAX_AGE_MS = 3_600_000;
const RATE_LIMIT_SWEEP_BATCH = 200;

export const sweepRateLimits = internalMutation({
  args: {},
  handler: async (ctx): Promise<number> => {
    const stale = await ctx.db
      .query("rateLimits")
      .withIndex("by_window_start", (q) =>
        q.lt("windowStart", Date.now() - RATE_LIMIT_ROW_MAX_AGE_MS),
      )
      .take(RATE_LIMIT_SWEEP_BATCH);
    for (const row of stale) await ctx.db.delete(row._id);
    if (stale.length === RATE_LIMIT_SWEEP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.lifecycle.sweepRateLimits, {});
    }
    return stale.length;
  },
});

/** Housekeeping: drops proposals nobody acted on. Cards stay for audit. */
export const expireStalePriceCards = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const sent = await ctx.db
      .query("priceCards")
      .withIndex("by_status_expiry", (q) => q.eq("status", "sent"))
      .take(200);

    let expired = 0;
    for (const card of sent as Doc<"priceCards">[]) {
      if (card.expiresAt === null || card.expiresAt > now) continue;
      await ctx.db.patch(card._id, { status: "expired", updatedAt: now });
      expired += 1;
    }
    return expired;
  },
});

