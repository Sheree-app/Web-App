/**
 * Constant-time string comparison for secrets. The loop always walks the longer
 * of the two inputs, so neither the position of the first mismatch nor the
 * length of the expected value is revealed by timing.
 */
export function safeEqual(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < length; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

