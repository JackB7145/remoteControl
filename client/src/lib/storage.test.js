import { describe, expect, test, vi } from 'vitest';
import { load, save } from './storage.js';

describe('storage', () => {
  test('round-trips JSON values under a namespaced key', () => {
    save('settings', { quality: 'low', sensitivity: 2 });
    expect(load('settings', null)).toEqual({ quality: 'low', sensitivity: 2 });
    expect(localStorage.getItem('universal-remote.settings')).toBe('{"quality":"low","sensitivity":2}');
  });

  test('returns the fallback for missing or corrupt values', () => {
    expect(load('missing', 'fallback')).toBe('fallback');
    localStorage.setItem('universal-remote.bad', '{not json');
    expect(load('bad', 42)).toBe(42);
  });

  test('saving null or undefined removes the key', () => {
    save('token', 'abc');
    save('token', null);
    expect(localStorage.getItem('universal-remote.token')).toBeNull();
  });

  test('never throws when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceeded');
    });
    expect(load('anything', 'safe')).toBe('safe');
    expect(() => save('anything', 1)).not.toThrow();
  });
});
