import { randomBytes, timingSafeEqual } from 'crypto';

/**
 * Generates a cryptographically secure, URL-safe 32-hex-char token used as
 * the Telegram deep-link `/start` payload. 16 random bytes -> 128 bits of
 * entropy, hex-encoded so it's safe inside a `t.me/Bot?start=` query value
 * (Telegram restricts start payloads to [A-Za-z0-9_-], hex satisfies this).
 */
export function generateSecureToken(): string {
  return randomBytes(16).toString('hex');
}

/**
 * Constant-time string comparison to avoid timing side-channels when
 * validating tokens looked up from the database against attacker input.
 */
export function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
