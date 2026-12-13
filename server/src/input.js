// Mouse and keyboard injection through user32.dll (Windows only).
import koffi from 'koffi';
import { KEYS, resolveKey } from './keys.js';

const INPUT_MOUSE = 0;
const INPUT_KEYBOARD = 1;

const MOUSEEVENTF_MOVE = 0x0001;
const MOUSEEVENTF_LEFTDOWN = 0x0002;
const MOUSEEVENTF_LEFTUP = 0x0004;
const MOUSEEVENTF_RIGHTDOWN = 0x0008;
const MOUSEEVENTF_RIGHTUP = 0x0010;
const MOUSEEVENTF_MIDDLEDOWN = 0x0020;
const MOUSEEVENTF_MIDDLEUP = 0x0040;
const MOUSEEVENTF_WHEEL = 0x0800;
const MOUSEEVENTF_HWHEEL = 0x1000;

const KEYEVENTF_EXTENDEDKEY = 0x0001;
const KEYEVENTF_KEYUP = 0x0002;
const KEYEVENTF_UNICODE = 0x0004;

const SM_CXSCREEN = 0;
const SM_CYSCREEN = 1;
const DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4;

const BUTTONS = {
  left: [MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP],
  right: [MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP],
  middle: [MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP],
};

function createWindowsInput() {
  const user32 = koffi.load('user32.dll');

  const POINT = koffi.struct('POINT', { x: 'long', y: 'long' });
  const MOUSEINPUT = koffi.struct('MOUSEINPUT', {
    dx: 'long', dy: 'long', mouseData: 'uint32_t', dwFlags: 'uint32_t', time: 'uint32_t', dwExtraInfo: 'uintptr_t',
  });
  const KEYBDINPUT = koffi.struct('KEYBDINPUT', {
    wVk: 'uint16_t', wScan: 'uint16_t', dwFlags: 'uint32_t', time: 'uint32_t', dwExtraInfo: 'uintptr_t',
  });
  const HARDWAREINPUT = koffi.struct('HARDWAREINPUT', { uMsg: 'uint32_t', wParamL: 'uint16_t', wParamH: 'uint16_t' });
  const INPUT = koffi.struct('INPUT', {
    type: 'uint32_t',
    u: koffi.union('INPUT_UNION', { mi: MOUSEINPUT, ki: KEYBDINPUT, hi: HARDWAREINPUT }),
  });
  const INPUT_SIZE = koffi.sizeof(INPUT);

  const SendInput = user32.func('uint32_t __stdcall SendInput(uint32_t cInputs, INPUT *pInputs, int cbSize)');
  const GetCursorPos = user32.func('bool __stdcall GetCursorPos(_Out_ POINT *pt)');
  const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int x, int y)');
  const GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int index)');

  // Work in physical pixels so coordinates match the screen capture on scaled (e.g. 150%) displays.
  try {
    const setContext = user32.func('bool __stdcall SetProcessDpiAwarenessContext(intptr_t value)');
    if (!setContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) throw new Error('rejected');
  } catch {
    user32.func('bool __stdcall SetProcessDPIAware()')();
  }

  const send = (inputs) => SendInput(inputs.length, inputs, INPUT_SIZE);
  const mouse = (dwFlags, mouseData = 0) => ({
    type: INPUT_MOUSE,
    u: { mi: { dx: 0, dy: 0, mouseData: mouseData >>> 0, dwFlags, time: 0, dwExtraInfo: 0 } },
  });
  const key = (wVk, wScan, dwFlags) => ({
    type: INPUT_KEYBOARD,
    u: { ki: { wVk, wScan, dwFlags, time: 0, dwExtraInfo: 0 } },
  });
  const vkInput = (name, up) => {
    const { vk, extended } = KEYS[name];
    return key(vk, 0, (extended ? KEYEVENTF_EXTENDEDKEY : 0) | (up ? KEYEVENTF_KEYUP : 0));
  };

  const screenSize = () => ({ width: GetSystemMetrics(SM_CXSCREEN), height: GetSystemMetrics(SM_CYSCREEN) });
  const cursor = () => {
    const pt = {};
    GetCursorPos(pt);
    return { x: pt.x, y: pt.y };
  };

  return {
    available: true,
    screenSize,
    cursor,

    moveBy(dx, dy) {
      const { x, y } = cursor();
      SetCursorPos(Math.round(x + dx), Math.round(y + dy));
    },

    /** Moves to a point on the primary screen given as fractions (0..1) of its size. */
    moveTo(nx, ny) {
      const { width, height } = screenSize();
      SetCursorPos(Math.round(nx * (width - 1)), Math.round(ny * (height - 1)));
    },

    button(which, action) {
      const [down, up] = BUTTONS[which];
      if (action === 'down') return send([mouse(down)]);
      if (action === 'up') return send([mouse(up)]);
      const click = [mouse(down), mouse(up)];
      return send(action === 'double' ? [...click, ...click] : click);
    },

    /** Positive dy scrolls up, positive dx scrolls right (Windows wheel convention, 120 per notch). */
    scroll(dy, dx = 0) {
      const inputs = [];
      if (dy) inputs.push(mouse(MOUSEEVENTF_WHEEL, dy));
      if (dx) inputs.push(mouse(MOUSEEVENTF_HWHEEL, dx));
      if (inputs.length) send(inputs);
    },

    /** Types arbitrary text (emoji and non-Latin scripts included) as Unicode key events. */
    typeText(text) {
      const inputs = [];
      for (const ch of text) {
        if (ch === '\n') {
          inputs.push(vkInput('enter', false), vkInput('enter', true));
          continue;
        }
        // Characters outside the BMP are sent as their two UTF-16 surrogate halves.
        for (let i = 0; i < ch.length; i++) {
          const unit = ch.charCodeAt(i);
          inputs.push(key(0, unit, KEYEVENTF_UNICODE), key(0, unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
        }
      }
      if (inputs.length) send(inputs);
    },

    /** Presses a whitelisted key while holding the given modifiers (e.g. alt + tab). */
    pressKey(name, modifiers = []) {
      const target = resolveKey(name);
      if (!target) throw new Error(`Unknown key: ${name}`);
      send([
        ...modifiers.map((m) => vkInput(m, false)),
        vkInput(target.name, false),
        vkInput(target.name, true),
        ...modifiers.toReversed().map((m) => vkInput(m, true)),
      ]);
    },
  };
}

function createUnavailableInput() {
  const fail = () => {
    throw new Error('Input control is only supported on Windows');
  };
  return {
    available: false,
    screenSize: () => ({ width: 0, height: 0 }),
    cursor: () => ({ x: 0, y: 0 }),
    moveBy: fail, moveTo: fail, button: fail, scroll: fail, typeText: fail, pressKey: fail,
  };
}

export const input = process.platform === 'win32' ? createWindowsInput() : createUnavailableInput();
