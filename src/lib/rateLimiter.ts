/**
 * Token Bucket rate limiter.
 *
 * Ships with an in-memory store suitable for a single Node.js process
 * (works fine on a traditional Node server or during local dev). The
 * `RateLimitStore` interface is intentionally storage-agnostic so this can
 * be swapped for a Redis-backed implementation (e.g. Upstash) in a true
 * multi-instance serverless deployment without touching call sites.
 *
 * To go Redis-ready: implement RateLimitStore against ioredis/Upstash,
 * using a Lua script or MULTI/EXEC for atomic refill+consume, then pass it
 * to createRateLimiter() instead of the default MemoryRateLimitStore.
 */

interface BucketState {
  tokens: number;
  lastRefillMs: number;
}

export interface RateLimitStore {
  consume(key: string, cost: number): Promise<{ allowed: boolean; remaining: number; retryAfterMs: number }>;
}

export interface TokenBucketOptions {
  /** Maximum tokens the bucket can hold (burst capacity). */
  capacity: number;
  /** Tokens replenished per millisecond. */
  refillRatePerMs: number;
}

class MemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<string, BucketState>();
  private readonly options: TokenBucketOptions;

  constructor(options: TokenBucketOptions) {
    this.options = options;
    // Periodically evict stale buckets so memory doesn't grow unbounded.
    const interval = setInterval(() => this.evictStale(), 10 * 60 * 1000);
    if (typeof interval.unref === 'function') interval.unref();
  }

  private evictStale(): void {
    const now = Date.now();
    for (const [key, bucket] of this.buckets.entries()) {
      if (now - bucket.lastRefillMs > 30 * 60 * 1000) {
        this.buckets.delete(key);
      }
    }
  }

  async consume(
    key: string,
    cost: number,
  ): Promise<{ allowed: boolean; remaining: number; retryAfterMs: number }> {
    const now = Date.now();
    const existing = this.buckets.get(key);

    let tokens: number;
    let lastRefillMs: number;

    if (!existing) {
      tokens = this.options.capacity;
      lastRefillMs = now;
    } else {
      const elapsed = now - existing.lastRefillMs;
      tokens = Math.min(this.options.capacity, existing.tokens + elapsed * this.options.refillRatePerMs);
      lastRefillMs = now;
    }

    if (tokens >= cost) {
      tokens -= cost;
      this.buckets.set(key, { tokens, lastRefillMs });
      return { allowed: true, remaining: Math.floor(tokens), retryAfterMs: 0 };
    }

    this.buckets.set(key, { tokens, lastRefillMs });
    const deficit = cost - tokens;
    const retryAfterMs = Math.ceil(deficit / this.options.refillRatePerMs);
    return { allowed: false, remaining: Math.floor(tokens), retryAfterMs };
  }
}

export function createRateLimiter(options: TokenBucketOptions, store?: RateLimitStore) {
  const backingStore = store ?? new MemoryRateLimitStore(options);

  return {
    /**
     * Attempts to consume `cost` tokens (default 1) for the given key
     * (typically a client IP or IP+route composite).
     */
    async check(key: string, cost = 1) {
      return backingStore.consume(key, cost);
    },
  };
}

/**
 * Shared limiter for the public lead-capture endpoint:
 * capacity 5 (burst of 5 submissions), refilling 1 token every 60s per IP.
 * Tuned to allow a genuine visitor to retry after a validation typo,
 * while blocking scripted flooding.
 */
export const leadSubmissionLimiter = createRateLimiter({
  capacity: 5,
  refillRatePerMs: 1 / 60_000,
});

/** Stricter limiter for the Telegram webhook to blunt update-flood abuse. */
export const telegramWebhookLimiter = createRateLimiter({
  capacity: 20,
  refillRatePerMs: 20 / 60_000,
});

/** Extracts a best-effort client IP from standard proxy headers. */
export function getClientIp(headers: Headers): string {
  const forwardedFor = headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim() ?? 'unknown';
  }
  const realIp = headers.get('x-real-ip');
  if (realIp) return realIp;
  return 'unknown';
}
