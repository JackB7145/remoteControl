// Virtual-key codes: https://learn.microsoft.com/windows/win32/inputdev/virtual-key-codes
// `extended` keys need KEYEVENTF_EXTENDEDKEY or Windows treats them as their numpad twins.

const named = {
  backspace: { vk: 0x08 },
  tab: { vk: 0x09 },
  enter: { vk: 0x0d },
  shift: { vk: 0x10 },
  ctrl: { vk: 0x11 },
  alt: { vk: 0x12 },
  escape: { vk: 0x1b },
  space: { vk: 0x20 },
  pageup: { vk: 0x21, extended: true },
  pagedown: { vk: 0x22, extended: true },
  end: { vk: 0x23, extended: true },
  home: { vk: 0x24, extended: true },
  left: { vk: 0x25, extended: true },
  up: { vk: 0x26, extended: true },
  right: { vk: 0x27, extended: true },
  down: { vk: 0x28, extended: true },
  insert: { vk: 0x2d, extended: true },
  delete: { vk: 0x2e, extended: true },
  win: { vk: 0x5b, extended: true },
  volume_mute: { vk: 0xad, extended: true },
  volume_down: { vk: 0xae, extended: true },
  volume_up: { vk: 0xaf, extended: true },
  media_next: { vk: 0xb0, extended: true },
  media_prev: { vk: 0xb1, extended: true },
  media_stop: { vk: 0xb2, extended: true },
  media_playpause: { vk: 0xb3, extended: true },
};

for (let i = 1; i <= 12; i++) named[`f${i}`] = { vk: 0x6f + i };
for (let c = 0; c < 26; c++) named[String.fromCharCode(97 + c)] = { vk: 0x41 + c };
for (let d = 0; d <= 9; d++) named[String(d)] = { vk: 0x30 + d };

export const KEYS = Object.freeze(named);
export const MODIFIERS = Object.freeze(['ctrl', 'alt', 'shift', 'win']);

/** Looks up a key by name (case-insensitive). Returns null for anything not whitelisted. */
export function resolveKey(name) {
  if (typeof name !== 'string') return null;
  const key = name.toLowerCase();
  return Object.hasOwn(KEYS, key) ? { name: key, ...KEYS[key] } : null;
}

/** Keeps only known modifiers, de-duplicated, in a stable order. */
export function resolveModifiers(list) {
  if (!Array.isArray(list)) return [];
  const wanted = new Set(list.filter((m) => typeof m === 'string').map((m) => m.toLowerCase()));
  return MODIFIERS.filter((m) => wanted.has(m));
}
