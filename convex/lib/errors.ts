import { ConvexError } from "convex/values";

/**
 * Convex redacts a plain `Error` to "Server Error" in production, so anything a
 * person should read must be a `ConvexError` whose data is `{ code, message }`
 * (the app's `userMessage` reads exactly that shape).
 */
export type AppErrorData = { code: string; message: string };

export const appError = (code: string, message: string) =>
  new ConvexError<AppErrorData>({ code, message });

export const MESSAGES_UNAVAILABLE = "Messages are temporarily unavailable. Please try again in a moment.";

/**
 * A failure that is our problem, not the user's (missing config, the booking
 * backend down, an invariant broken). The real cause is logged; the user sees
 * generic copy.
 */
export function serviceUnavailable(cause: string): ConvexError<AppErrorData> {
  console.error(`[messaging] ${cause}`);
  return appError("service_unavailable", MESSAGES_UNAVAILABLE);
}

