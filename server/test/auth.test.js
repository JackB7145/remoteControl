import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuth } from '../src/auth.js';

test('correct passcode returns a token that verifies', () => {
  const auth = createAuth('open-sesame');
  const result = auth.login('1.2.3.4', 'open-sesame');
  assert.equal(result.ok, true);
  assert.equal(auth.verifyToken(result.token), true);
});

test('surrounding whitespace in the attempt is ignored', () => {
  assert.equal(createAuth('abc123').login('ip', '  abc123 ').ok, true);
});

test('wrong passcode, missing passcode and bad tokens are rejected', () => {
  const auth = createAuth('open-sesame');
  assert.equal(auth.login('ip', 'nope').status, 401);
  assert.equal(auth.login('ip', undefined).status, 401);
  assert.equal(auth.verifyToken('forged'), false);
  assert.equal(auth.verifyToken(''), false);
  assert.equal(auth.verifyToken(undefined), false);
});

test('tokens are stable across restarts and change with the passcode', () => {
  const a = createAuth('one').login('ip', 'one').token;
  assert.equal(createAuth('one').login('ip', 'one').token, a);
  assert.notEqual(createAuth('two').login('ip', 'two').token, a);
});

test('locks an IP out after repeated failures, then lets it retry after the window', () => {
  let time = 0;
  const auth = createAuth('secret', { maxFailures: 3, windowMs: 60_000, now: () => time });
  for (let i = 0; i < 3; i++) assert.equal(auth.login('bad', 'x').status, 401);

  const locked = auth.login('bad', 'secret');
  assert.equal(locked.status, 429);
  assert.equal(locked.retryAfter, 60);
  assert.equal(auth.login('good', 'secret').ok, true, 'other IPs are unaffected');

  time = 60_001;
  assert.equal(auth.login('bad', 'secret').ok, true);
});
