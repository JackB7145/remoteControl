import { describe, expect, test, vi } from 'vitest';
import { login, LoginError } from './api.js';

const respond = (status, body) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('login', () => {
  test('posts the passcode and returns the token', async () => {
    const fetch = respond(200, { token: 'tok' });
    await expect(login('secret')).resolves.toBe('tok');
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/api/login');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ passcode: 'secret' });
  });

  test('surfaces the server error for a wrong passcode', async () => {
    respond(401, { error: 'Wrong passcode' });
    await expect(login('x')).rejects.toMatchObject({ message: 'Wrong passcode', status: 401 });
  });

  test('explains the lockout with the retry time', async () => {
    respond(429, { error: 'Too many attempts', retryAfter: 42 });
    await expect(login('x')).rejects.toThrow('Try again in 42s');
  });

  test('a network failure says the PC is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const err = await login('x').catch((e) => e);
    expect(err).toBeInstanceOf(LoginError);
    expect(err.message).toMatch(/Can't reach your PC/);
  });

  test('a non-JSON error page still produces a sensible message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>502</html>', { status: 502 }));
    await expect(login('x')).rejects.toThrow('Login failed');
  });
});
