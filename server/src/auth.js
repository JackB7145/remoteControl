import crypto from 'node:crypto';

const TOKEN_CONTEXT = 'universal-remote/session/v1';

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest();

/** Constant-time string comparison (hashing first makes the lengths equal). */
export function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

/**
 * Passcode login with a per-IP failure limit.
 *
 * The session token is an HMAC of the passcode, so it survives server restarts
 * and every issued token is revoked by changing REMOTE_PASSCODE.
 */
export function createAuth(passcode, { maxFailures = 5, windowMs = 5 * 60_000, now = Date.now } = {}) {
  if (!passcode) throw new Error('A passcode is required');
  const token = crypto.createHmac('sha256', passcode).update(TOKEN_CONTEXT).digest('base64url');
  const failures = new Map(); // ip -> { count, resetAt }

  function prune(time) {
    for (const [ip, entry] of failures) if (entry.resetAt <= time) failures.delete(ip);
  }

  return {
    verifyToken(candidate) {
      return typeof candidate === 'string' && candidate.length > 0 && safeEqual(candidate, token);
    },

    /** @returns {{ok: true, token: string} | {ok: false, status: number, error: string, retryAfter?: number}} */
    login(ip, attempt) {
      const time = now();
      prune(time);
      const entry = failures.get(ip);
      if (entry && entry.count >= maxFailures) {
        const retryAfter = Math.ceil((entry.resetAt - time) / 1000);
        return { ok: false, status: 429, error: 'Too many attempts', retryAfter };
      }

      if (typeof attempt === 'string' && attempt.length > 0 && safeEqual(attempt.trim(), passcode)) {
        failures.delete(ip);
        return { ok: true, token };
      }

      const next = entry ?? { count: 0, resetAt: time + windowMs };
      next.count += 1;
      failures.set(ip, next);
      return { ok: false, status: 401, error: 'Wrong passcode' };
    },
  };
}
