export class LoginError extends Error {
  constructor(message, { status, retryAfter } = {}) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export async function login(passcode) {
  let res;
  try {
    res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
  } catch {
    throw new LoginError("Can't reach your PC. Is the server running?");
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok && data.token) return data.token;
  if (res.status === 429) {
    throw new LoginError(`Too many attempts. Try again in ${data.retryAfter ?? 60}s.`, data);
  }
  throw new LoginError(data.error || 'Login failed', { status: res.status });
}
