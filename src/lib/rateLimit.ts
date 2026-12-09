export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

const MAX_STORE_ENTRIES = 10_000;

export class MemoryRateLimiter {
  private readonly store = new Map<string, BucketEntry>();

  check(key: string, limit: number, windowMs: number, nowMs = Date.now()): RateLimitDecision {
    if (this.store.size >= MAX_STORE_ENTRIES) {
      for (const [entryKey, entry] of this.store.entries()) {
        if (entry.resetAt <= nowMs) this.store.delete(entryKey);
      }
      if (this.store.size >= MAX_STORE_ENTRIES) {
        this.store.clear();
      }
    }

    const existing = this.store.get(key);
    if (!existing || existing.resetAt <= nowMs) {
      this.store.set(key, { count: 1, resetAt: nowMs + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSeconds: Math.ceil(windowMs / 1000),
      };
    }

    if (existing.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }
}

const globalLimiter = new MemoryRateLimiter();

export function clientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp.slice(0, 64);
  return 'unknown';
}

export function enforceRateLimit(
  request: Request,
  options: {
    scope: string;
    subject?: string;
    limit: number;
    windowMs: number;
  },
): Response | null {
  const ip = clientIpFromRequest(request);
  const key = options.subject ? `${options.scope}:${options.subject}:${ip}` : `${options.scope}:${ip}`;
  const decision = globalLimiter.check(key, options.limit, options.windowMs);
  if (decision.allowed) return null;

  return Response.json(
    { error: 'Too many requests. Please wait a moment and try again.' },
    {
      status: 429,
      headers: {
        'Retry-After': String(decision.retryAfterSeconds),
        'Cache-Control': 'no-store',
      },
    },
  );
}
