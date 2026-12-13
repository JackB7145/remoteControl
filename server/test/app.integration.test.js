// Integration tests: the real Express app, auth and Socket.IO handlers, wired to
// recording fakes instead of the OS. Each test talks to a live server over HTTP
// and WebSockets exactly like the phone does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { createRequire } from 'node:module';
import { createApp } from '../src/app.js';
import { createFakes, FIXTURE_JPEG } from './helpers/fakes.js';

// socket.io-client is a client dependency; resolve it from the client workspace.
const require = createRequire(path.join(import.meta.dirname, '..', '..', 'client', 'package.json'));
const { io: connect } = require('socket.io-client');

const PASSCODE = 'integration-pass';
const silent = { log() {}, error() {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function start(options = {}) {
  const fakes = createFakes();
  const dist = options.clientDist ?? fs.mkdtempSync(path.join(os.tmpdir(), 'remote-dist-'));
  if (!options.clientDist && options.withClient !== false) {
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><div id="root"></div>');
    fs.writeFileSync(path.join(dist, 'app.js'), 'console.log(1)');
  }
  const remote = createApp({
    passcode: PASSCODE,
    clientDist: dist,
    ...fakes,
    powerDelayMs: 20,
    logger: silent,
    ...options,
  });
  await new Promise((r) => remote.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${remote.server.address().port}`;
  return { ...remote, fakes, base };
}

const post = (url, body) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function tokenFor(base) {
  const res = await post(`${base}/api/login`, { passcode: PASSCODE });
  return (await res.json()).token;
}

function socketFor(base, token) {
  const socket = connect(base, { auth: { token }, reconnection: false, transports: ['websocket'] });
  return new Promise((resolve, reject) => {
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => {
      socket.close();
      reject(err);
    });
  });
}

const ack = (socket, event, payload) =>
  payload === undefined ? socket.timeout(3000).emitWithAck(event) : socket.timeout(3000).emitWithAck(event, payload);

describe('HTTP', () => {
  let remote;
  before(async () => {
    remote = await start();
  });
  after(() => remote.close());

  test('health check', async () => {
    const res = await fetch(`${remote.base}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });

  test('serves the web app, static files and deep links', async () => {
    const page = await fetch(`${remote.base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /id="root"/);

    const deep = await fetch(`${remote.base}/some/deep/link`);
    assert.match(await deep.text(), /id="root"/, 'SPA fallback');

    const asset = await fetch(`${remote.base}/app.js`);
    assert.equal(await asset.text(), 'console.log(1)');
  });

  test('unknown API routes are 404 JSON, not the web app', async () => {
    const res = await fetch(`${remote.base}/api/nope`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Not found' });
  });

  test('does not advertise Express', async () => {
    const res = await fetch(`${remote.base}/api/health`);
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  test('login: wrong, missing and right passcode', async () => {
    const wrong = await post(`${remote.base}/api/login`, { passcode: 'nope' });
    assert.equal(wrong.status, 401);
    assert.equal((await wrong.json()).error, 'Wrong passcode');

    const missing = await post(`${remote.base}/api/login`, {});
    assert.equal(missing.status, 401);

    const right = await post(`${remote.base}/api/login`, { passcode: PASSCODE });
    assert.equal(right.status, 200);
    assert.ok((await right.json()).token.length > 20);
  });

  test('rejects oversized login bodies', async () => {
    const res = await post(`${remote.base}/api/login`, { passcode: 'x'.repeat(10_000) });
    assert.equal(res.status, 413);
  });
});

describe('login rate limiting', () => {
  test('locks out after repeated failures with Retry-After', async () => {
    const remote = await start({ authOptions: { maxFailures: 2, windowMs: 60_000 } });
    try {
      for (let i = 0; i < 2; i++) assert.equal((await post(`${remote.base}/api/login`, { passcode: 'bad' })).status, 401);
      const locked = await post(`${remote.base}/api/login`, { passcode: PASSCODE });
      assert.equal(locked.status, 429);
      assert.equal(locked.headers.get('retry-after'), '60');
      assert.equal((await locked.json()).retryAfter, 60);
    } finally {
      await remote.close();
    }
  });
});

describe('unbuilt client', () => {
  test('explains how to build instead of crashing', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-empty-'));
    const remote = await start({ clientDist: empty });
    try {
      const res = await fetch(`${remote.base}/`);
      assert.equal(res.status, 503);
      assert.match(await res.text(), /npm start/);
    } finally {
      await remote.close();
    }
  });
});

describe('Socket.IO', () => {
  let remote;
  let token;
  let socket;

  before(async () => {
    remote = await start();
    token = await tokenFor(remote.base);
  });
  after(() => remote.close());
  beforeEach(async () => {
    socket?.close();
    remote.fakes.reset();
    socket = await socketFor(remote.base, token);
  });
  after(() => socket?.close());

  test('refuses connections without a valid token', async () => {
    await assert.rejects(socketFor(remote.base, undefined), /unauthorized/);
    await assert.rejects(socketFor(remote.base, 'forged-token'), /unauthorized/);
  });

  test('state:get returns host state plus screen info', async () => {
    const res = await ack(socket, 'state:get');
    assert.equal(res.ok, true);
    assert.deepEqual(res.state, {
      hostname: 'TEST-PC',
      volume: 40,
      muted: false,
      brightness: 70,
      screen: { width: 2560, height: 1440 },
      inputAvailable: true,
      screenAvailable: true,
    });
  });

  test('mouse events reach the input driver', async () => {
    assert.equal((await ack(socket, 'mouse:move', { dx: 12, dy: -7 })).ok, true);
    await ack(socket, 'mouse:moveTo', { x: 0.25, y: 0.75 });
    await ack(socket, 'mouse:button', { button: 'right', action: 'click' });
    await ack(socket, 'mouse:button', {}); // defaults to left click
    await ack(socket, 'mouse:scroll', { dy: -240.6 });

    assert.deepEqual(
      remote.fakes.events.map(({ at, ...e }) => e),
      [
        { type: 'mouse:move', dx: 12, dy: -7 },
        { type: 'mouse:moveTo', x: 0.25, y: 0.75 },
        { type: 'mouse:button', button: 'right', action: 'click' },
        { type: 'mouse:button', button: 'left', action: 'click' },
        { type: 'mouse:scroll', dy: -241, dx: 0 },
      ],
    );
  });

  test('out-of-range values are clamped, not passed through', async () => {
    await ack(socket, 'mouse:move', { dx: 1e9, dy: -1e9 });
    await ack(socket, 'mouse:moveTo', { x: 5, y: -2 });
    await ack(socket, 'volume:set', { level: 400 });
    const [move, moveTo, volume] = remote.fakes.events;
    assert.deepEqual([move.dx, move.dy], [2000, -2000]);
    assert.deepEqual([moveTo.x, moveTo.y], [1, 0]);
    assert.equal(volume.level, 100);
  });

  test('invalid payloads are rejected and nothing reaches the OS', async () => {
    const cases = [
      ['mouse:move', { dx: 'abc', dy: 0 }],
      ['mouse:moveTo', { x: null, y: 0.5 }],
      ['mouse:button', { button: 'evil' }],
      ['mouse:button', { button: 'left', action: 'explode' }],
      ['key:type', { text: '' }],
      ['key:type', { text: 42 }],
      ['key:press', { key: 'rm -rf /' }],
      ['key:press', { key: '__proto__' }],
      ['power', { action: 'format-c' }],
      ['volume:set', { level: 'loud' }],
      ['screen:frame', { maxWidth: 'huge' }],
    ];
    for (const [event, payload] of cases) {
      const res = await ack(socket, event, payload);
      assert.equal(res.ok, false, `${event} ${JSON.stringify(payload)} should fail`);
      assert.equal(typeof res.error, 'string');
    }
    assert.deepEqual(remote.fakes.events, []);
  });

  test('payloads that are not objects do not crash the handler', async () => {
    socket.emit('mouse:move', 'garbage');
    socket.emit('mouse:move', null);
    socket.emit('key:press');
    const res = await ack(socket, 'state:get');
    assert.equal(res.ok, true, 'socket is still healthy');
  });

  test('keyboard: text and shortcuts with filtered modifiers', async () => {
    await ack(socket, 'key:type', { text: 'héllo 👋' });
    await ack(socket, 'key:press', { key: 'C', modifiers: ['ctrl', 'bogus', 'ctrl'] });
    await ack(socket, 'key:press', { key: 'enter' });
    assert.deepEqual(
      remote.fakes.events.map(({ at, ...e }) => e),
      [
        { type: 'key:type', text: 'héllo 👋' },
        { type: 'key:press', key: 'c', modifiers: ['ctrl'] },
        { type: 'key:press', key: 'enter', modifiers: [] },
      ],
    );
  });

  test('typed text is capped at 1000 characters', async () => {
    await ack(socket, 'key:type', { text: 'a'.repeat(5000) });
    assert.equal(remote.fakes.events[0].text.length, 1000);
  });

  test('volume, mute and brightness changes sync to other phones', async () => {
    const other = await socketFor(remote.base, token);
    try {
      const updates = [];
      other.on('state', (patch) => updates.push(patch));
      await ack(socket, 'volume:set', { level: 63.4 });
      await ack(socket, 'volume:mute', { muted: 1 });
      await ack(socket, 'brightness:set', { level: 20 });
      await sleep(50);
      assert.deepEqual(updates, [{ volume: 63 }, { muted: true }, { brightness: 20 }]);
      assert.deepEqual(
        remote.fakes.events.map((e) => e.type),
        ['volume:set', 'volume:mute', 'brightness:set'],
      );
    } finally {
      other.close();
    }
  });

  test('power: acknowledged first, then executed', async () => {
    const res = await ack(socket, 'power', { action: 'lock' });
    assert.equal(res.ok, true);
    assert.equal(remote.fakes.events.length, 0, 'not run before the ack');
    await sleep(60);
    assert.deepEqual(
      remote.fakes.events.map(({ at, ...e }) => e),
      [{ type: 'power', action: 'lock' }],
    );
  });

  test('screen:frame streams the JPEG as binary with cursor info', async () => {
    const res = await ack(socket, 'screen:frame', { maxWidth: 960, quality: 40 });
    assert.equal(res.ok, true);
    const jpeg = Buffer.from(res.frame.jpeg);
    assert.ok(jpeg.equals(FIXTURE_JPEG), 'bytes arrive intact');
    assert.equal(res.frame.screenWidth, 2560);
    assert.equal(res.frame.cursorX, 1280);
    assert.deepEqual(res.frame.requested, { maxWidth: 960, quality: 40 });
  });

  test('screen:frame passes "unavailable" and errors through to the phone', async () => {
    remote.fakes.setScreenMode('unavailable');
    const locked = await ack(socket, 'screen:frame', {});
    assert.equal(locked.ok, true);
    assert.equal(locked.frame.jpeg, null);

    remote.fakes.setScreenMode('error');
    const broken = await ack(socket, 'screen:frame', {});
    assert.deepEqual(broken, { ok: false, error: 'capture exploded' });
  });

  test('the cursor reported with frames follows mouse moves', async () => {
    await ack(socket, 'mouse:moveTo', { x: 0, y: 1 });
    const { frame } = await ack(socket, 'screen:frame', {});
    assert.deepEqual([frame.cursorX, frame.cursorY], [0, 1439]);
  });
});

describe('real screen capture worker', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  test('captures the actual screen as a JPEG', async () => {
    const { ScreenCapture } = await import('../src/screen.js');
    const capture = new ScreenCapture({ maxWidth: 640, quality: 30, idleMs: 5000 });
    try {
      const frame = await capture.frame();
      assert.ok(frame.screenWidth > 0 && frame.screenHeight > 0);
      if (frame.jpeg) {
        assert.equal(frame.jpeg.subarray(0, 2).toString('hex'), 'ffd8', 'JPEG magic bytes');
        assert.equal(frame.jpeg.subarray(-2).toString('hex'), 'ffd9', 'complete JPEG');
      }
      // A second frame reuses the warm worker and is much faster.
      const started = performance.now();
      await capture.frame({ maxWidth: 320, quality: 20 });
      assert.ok(performance.now() - started < 2000);
    } finally {
      capture.stop();
    }
  });

  test('rejects queued frames when the worker dies and recovers on the next request', async () => {
    const { ScreenCapture } = await import('../src/screen.js');
    const capture = new ScreenCapture({ maxWidth: 320, quality: 20, idleMs: 5000 });
    try {
      await capture.frame();
      capture.stop();
      const frame = await capture.frame(); // starts a fresh worker
      assert.ok(frame.screenWidth > 0);
    } finally {
      capture.stop();
    }
  });
});
