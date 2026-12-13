import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CornerDownLeft, Delete } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { tick } from '../lib/haptics.js';

const MODIFIERS = [
  { id: 'ctrl', label: 'Ctrl' },
  { id: 'alt', label: 'Alt' },
  { id: 'shift', label: 'Shift' },
  { id: 'win', label: 'Win' },
];

const KEYS = [
  { key: 'escape', label: 'Esc' },
  { key: 'tab', label: 'Tab' },
  { key: 'left', label: <ArrowLeft className="size-4" />, aria: 'Left' },
  { key: 'up', label: <ArrowUp className="size-4" />, aria: 'Up' },
  { key: 'down', label: <ArrowDown className="size-4" />, aria: 'Down' },
  { key: 'right', label: <ArrowRight className="size-4" />, aria: 'Right' },
  { key: 'backspace', label: <Delete className="size-4" />, aria: 'Backspace' },
  { key: 'enter', label: <CornerDownLeft className="size-4" />, aria: 'Enter' },
];

/** Length of the shared prefix of two strings. */
function commonPrefix(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/**
 * Typing bar. Text is diffed against what was already sent, so autocorrect,
 * swipe typing and predictive text all turn into the right backspaces + text.
 * Modifier toggles are one-shot: tap Ctrl, then "c" sends Ctrl+C.
 */
export default function KeyboardBar({ emit }) {
  const inputRef = useRef(null);
  const sent = useRef('');
  const [value, setValue] = useState('');
  const [mods, setMods] = useState([]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const press = (key) => {
    emit('key:press', { key, modifiers: mods });
    setMods([]);
    tick();
  };

  const onChange = (e) => {
    const next = e.target.value;
    const prev = sent.current;

    // With a modifier armed, a single new letter becomes a shortcut instead of text.
    if (mods.length && next.length === prev.length + 1 && next.startsWith(prev)) {
      const ch = next.slice(-1).toLowerCase();
      if (/^[a-z0-9]$/.test(ch)) {
        press(ch);
        e.target.value = prev;
        return;
      }
    }

    const keep = commonPrefix(prev, next);
    for (let i = keep; i < prev.length; i++) emit('key:press', { key: 'backspace' });
    const added = next.slice(keep);
    if (added) emit('key:type', { text: added });
    sent.current = next;
    setValue(next);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      press('enter');
      sent.current = '';
      setValue('');
    } else if (e.key === 'Backspace' && !e.currentTarget.value) {
      // Nothing left in the field to delete; send the backspace straight through.
      e.preventDefault();
      press('backspace');
    }
  };

  const toggleMod = (id) => setMods((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));

  return (
    <div className="flex flex-col gap-2 border-t border-line bg-surface px-3 pt-2 pb-2">
      <div className="flex gap-1.5 overflow-x-auto">
        {MODIFIERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onPointerDown={(e) => e.preventDefault()} // keep the phone keyboard open
            onClick={() => toggleMod(id)}
            className={`h-9 min-w-12 rounded-lg px-2 text-xs font-semibold ${
              mods.includes(id) ? 'bg-accent text-white' : 'bg-raised text-white/80'
            }`}
          >
            {label}
          </button>
        ))}
        {KEYS.map(({ key, label, aria }) => (
          <button
            key={key}
            type="button"
            aria-label={aria}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => press(key)}
            className="flex h-9 min-w-10 items-center justify-center rounded-lg bg-raised px-2 text-xs font-semibold text-white/80 active:bg-line"
          >
            {label}
          </button>
        ))}
      </div>
      <input
        ref={inputRef}
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        placeholder={mods.length ? `${mods.join('+')} + key…` : 'Type to send keystrokes…'}
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="send"
        className="h-11 w-full rounded-xl border border-line bg-ink px-3 text-base text-white outline-none placeholder:text-muted focus:border-accent"
      />
    </div>
  );
}
