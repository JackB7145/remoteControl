// Socket.IO event handlers. Every payload is validated here; nothing from the
// client reaches the OS without being clamped or checked against a whitelist.
import { resolveKey, resolveModifiers } from './keys.js';
import { POWER_ACTIONS } from './system.js';

const MOUSE_BUTTONS = new Set(['left', 'right', 'middle']);
const BUTTON_ACTIONS = new Set(['click', 'double', 'down', 'up']);
const MAX_MOVE = 2000;
const MAX_SCROLL = 2400;
const MAX_TEXT = 1000;

export class ValidationError extends Error {}

/** A finite number clamped to [min, max], or a ValidationError. */
export function number(value, min, max, field) {
  // Only real numbers or numeric strings: Number(null), Number('') and Number(true) would sneak through as 0/1.
  const n = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN;
  if (!Number.isFinite(n)) throw new ValidationError(`${field} must be a number`);
  return Math.min(max, Math.max(min, n));
}

export function oneOf(value, allowed, field) {
  if (!allowed.has(value)) throw new ValidationError(`Invalid ${field}`);
  return value;
}

export function registerHandlers(io, socket, { input, system, screen, logger = console, powerDelayMs = 300 }) {
  /** Registers an event; replies through the ack callback when the client asked for one. */
  const on = (event, handler) => {
    socket.on(event, async (payload, ack) => {
      if (typeof payload === 'function') [payload, ack] = [undefined, payload];
      try {
        const result = await handler(payload ?? {});
        if (typeof ack === 'function') ack({ ok: true, ...result });
      } catch (err) {
        if (!(err instanceof ValidationError)) logger.error(`${event}: ${err.message}`);
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });
  };

  on('state:get', async () => ({
    state: {
      ...(await system.getState()),
      screen: input.screenSize(),
      inputAvailable: input.available,
      screenAvailable: screen.available,
    },
  }));

  // Mouse
  on('mouse:move', ({ dx, dy }) => {
    input.moveBy(number(dx, -MAX_MOVE, MAX_MOVE, 'dx'), number(dy, -MAX_MOVE, MAX_MOVE, 'dy'));
  });
  on('mouse:moveTo', ({ x, y }) => {
    input.moveTo(number(x, 0, 1, 'x'), number(y, 0, 1, 'y'));
  });
  on('mouse:button', ({ button = 'left', action = 'click' }) => {
    input.button(oneOf(button, MOUSE_BUTTONS, 'button'), oneOf(action, BUTTON_ACTIONS, 'action'));
  });
  on('mouse:scroll', ({ dy = 0, dx = 0 }) => {
    input.scroll(
      Math.round(number(dy, -MAX_SCROLL, MAX_SCROLL, 'dy')),
      Math.round(number(dx, -MAX_SCROLL, MAX_SCROLL, 'dx')),
    );
  });

  // Keyboard
  on('key:type', ({ text }) => {
    if (typeof text !== 'string' || text.length === 0) throw new ValidationError('text is required');
    input.typeText(text.slice(0, MAX_TEXT));
  });
  on('key:press', ({ key, modifiers }) => {
    const target = resolveKey(key);
    if (!target) throw new ValidationError('Unknown key');
    input.pressKey(target.name, resolveModifiers(modifiers));
  });

  // Audio / display
  on('volume:set', ({ level }) => {
    const volume = Math.round(number(level, 0, 100, 'level'));
    system.setVolume(volume);
    socket.broadcast.emit('state', { volume });
  });
  on('volume:mute', ({ muted }) => {
    const value = Boolean(muted);
    system.setMuted(value);
    socket.broadcast.emit('state', { muted: value });
  });
  on('brightness:set', ({ level }) => {
    const brightness = Math.round(number(level, 0, 100, 'level'));
    system.setBrightness(brightness);
    socket.broadcast.emit('state', { brightness });
  });

  // Power: ack first so the phone hears back before the PC goes away.
  on('power', ({ action }) => {
    oneOf(action, new Set(POWER_ACTIONS), 'action');
    logger.log(`Power action "${action}" requested by ${socket.handshake.address}`);
    setTimeout(() => system.power(action), powerDelayMs);
  });

  // Screen
  on('screen:frame', async ({ maxWidth, quality } = {}) => {
    const frame = await screen.frame({
      maxWidth: maxWidth === undefined ? undefined : number(maxWidth, 320, 3840, 'maxWidth'),
      quality: quality === undefined ? undefined : number(quality, 10, 95, 'quality'),
    });
    return { frame };
  });
}
