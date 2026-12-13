// Recording stand-ins for the real devices. They never touch the OS; every call
// is appended to `events` so tests can assert exactly what the phone caused.
import fs from 'node:fs';
import path from 'node:path';
import { resolveKey } from '../../src/keys.js';
import { POWER_ACTIONS } from '../../src/system.js';

export const FIXTURE_JPEG = fs.readFileSync(path.join(import.meta.dirname, '..', 'fixtures', 'screen.jpg'));
export const SCREEN = { width: 2560, height: 1440 };

export function createFakes({ state = {} } = {}) {
  const events = [];
  const record = (type, data = {}) => events.push({ type, ...data, at: Date.now() });
  const cursor = { x: SCREEN.width / 2, y: SCREEN.height / 2 };
  let screenMode = 'ok'; // ok | unavailable | error
  const hostState = { hostname: 'TEST-PC', volume: 40, muted: false, brightness: 70, ...state };

  const input = {
    available: true,
    screenSize: () => ({ ...SCREEN }),
    cursor: () => ({ ...cursor }),
    moveBy(dx, dy) {
      cursor.x = Math.min(SCREEN.width - 1, Math.max(0, cursor.x + dx));
      cursor.y = Math.min(SCREEN.height - 1, Math.max(0, cursor.y + dy));
      record('mouse:move', { dx, dy });
    },
    moveTo(nx, ny) {
      cursor.x = Math.round(nx * (SCREEN.width - 1));
      cursor.y = Math.round(ny * (SCREEN.height - 1));
      record('mouse:moveTo', { x: nx, y: ny });
    },
    button: (button, action) => record('mouse:button', { button, action }),
    scroll: (dy, dx) => record('mouse:scroll', { dy, dx }),
    typeText: (text) => record('key:type', { text }),
    pressKey(name, modifiers) {
      if (!resolveKey(name)) throw new Error(`Unknown key: ${name}`);
      record('key:press', { key: name, modifiers });
    },
  };

  const system = {
    async getState() {
      return { ...hostState };
    },
    setVolume(level) {
      hostState.volume = level;
      record('volume:set', { level });
    },
    setMuted(muted) {
      hostState.muted = muted;
      record('volume:mute', { muted });
    },
    setBrightness(level) {
      hostState.brightness = level;
      record('brightness:set', { level });
    },
    power(action) {
      if (!POWER_ACTIONS.includes(action)) throw new Error('bad action');
      record('power', { action });
    },
  };

  const screen = {
    available: true,
    frames: 0,
    lastRequest: null,
    async frame({ maxWidth, quality } = {}) {
      screen.frames += 1;
      screen.lastRequest = { maxWidth, quality };
      if (screenMode === 'error') throw new Error('capture exploded');
      return {
        jpeg: screenMode === 'unavailable' ? null : FIXTURE_JPEG,
        screenWidth: SCREEN.width,
        screenHeight: SCREEN.height,
        cursorX: cursor.x,
        cursorY: cursor.y,
        requested: { maxWidth, quality },
      };
    },
    stop() {},
  };

  return {
    events,
    input,
    system,
    screen,
    cursor,
    hostState,
    setScreenMode: (mode) => {
      screenMode = mode;
    },
    reset() {
      events.length = 0;
      screenMode = 'ok';
      screen.frames = 0;
      screen.lastRequest = null;
      Object.assign(cursor, { x: SCREEN.width / 2, y: SCREEN.height / 2 });
      Object.assign(hostState, { hostname: 'TEST-PC', volume: 40, muted: false, brightness: 70, ...state });
    },
  };
}
