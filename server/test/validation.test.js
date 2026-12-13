import assert from 'node:assert/strict';
import { test } from 'node:test';
import { number, oneOf, ValidationError } from '../src/handlers.js';
import { resolveKey, resolveModifiers } from '../src/keys.js';
import { latestOnly } from '../src/system.js';

test('number() clamps and rejects non-numbers', () => {
  assert.equal(number('5', 0, 10, 'x'), 5);
  assert.equal(number(99, 0, 10, 'x'), 10);
  assert.equal(number(-3, 0, 10, 'x'), 0);
  for (const bad of [NaN, Infinity, 'abc', undefined, {}, null, '', '  ', true, false, []]) {
    assert.throws(() => number(bad, 0, 10, 'x'), ValidationError);
  }
});

test('oneOf() only accepts whitelisted values', () => {
  const allowed = new Set(['lock', 'sleep']);
  assert.equal(oneOf('lock', allowed, 'action'), 'lock');
  assert.throws(() => oneOf('format c:', allowed, 'action'), ValidationError);
});

test('keys are whitelisted and case-insensitive', () => {
  assert.equal(resolveKey('Enter').vk, 0x0d);
  assert.equal(resolveKey('f11').vk, 0x7a);
  assert.equal(resolveKey('a').vk, 0x41);
  assert.equal(resolveKey('left').extended, true);
  assert.equal(resolveKey('toString'), null, 'no prototype keys');
  assert.equal(resolveKey('nope'), null);
  assert.equal(resolveKey(42), null);
});

test('modifiers are filtered, de-duplicated and ordered', () => {
  assert.deepEqual(resolveModifiers(['WIN', 'alt', 'alt', 'hyper', 3]), ['alt', 'win']);
  assert.deepEqual(resolveModifiers('ctrl'), []);
});

test('latestOnly() runs one call at a time and finishes on the newest value', async () => {
  const seen = [];
  let release;
  const set = latestOnly(async (v) => {
    seen.push(v);
    if (v === 1) await new Promise((r) => (release = r));
  });
  set(1);
  set(2);
  set(3);
  set(4);
  await new Promise((r) => setImmediate(r));
  release();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(seen, [1, 4]);
});
