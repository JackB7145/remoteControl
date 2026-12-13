import {
  AppWindow,
  LayoutGrid,
  Lock,
  LogOut,
  Maximize,
  Moon,
  Pause,
  Play,
  Power,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { tick } from '../lib/haptics.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { QUALITY_PRESETS } from './ScreenView.jsx';

const SHORTCUTS = [
  { label: 'Show desktop', icon: LayoutGrid, key: 'd', modifiers: ['win'] },
  { label: 'Switch app', icon: AppWindow, key: 'tab', modifiers: ['alt'] },
  { label: 'Fullscreen', icon: Maximize, key: 'f11' },
  { label: 'Close window', icon: X, key: 'f4', modifiers: ['alt'] },
];

const POWER = [
  { action: 'lock', label: 'Lock', icon: Lock, confirm: null },
  { action: 'sleep', label: 'Sleep', icon: Moon, confirm: 'The PC will go to sleep and the remote will disconnect.' },
  { action: 'restart', label: 'Restart', icon: RotateCcw, confirm: 'Unsaved work on the PC will be lost.' },
  { action: 'shutdown', label: 'Shut down', icon: Power, confirm: 'Unsaved work on the PC will be lost, and you can’t turn it back on from here.' },
];

/** Slider that follows the PC's value except while your finger is on it. */
function LevelSlider({ label, icon: Icon, value, onChange, trailing }) {
  const [local, setLocal] = useState(value ?? 0);
  const dragging = useRef(false);

  useEffect(() => {
    if (!dragging.current && value !== null && value !== undefined) setLocal(value);
  }, [value]);

  return (
    <div className="flex items-center gap-3">
      <Icon className="size-5 shrink-0 text-muted" aria-hidden="true" />
      <input
        type="range"
        min="0"
        max="100"
        value={local}
        aria-label={label}
        className="slider"
        style={{ '--fill': `${local}%` }}
        onPointerDown={() => {
          dragging.current = true;
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        onChange={(e) => {
          const next = Number(e.target.value);
          setLocal(next);
          onChange(next);
        }}
      />
      <span className="w-9 shrink-0 text-right font-mono text-sm tabular-nums">{local}</span>
      {/* Same width on every row (even without a button) so the sliders line up. */}
      <div className="flex w-20 shrink-0 justify-end">{trailing}</div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="rounded-3xl border border-line bg-surface p-4">
      <h2 className="mb-3 text-xs font-semibold tracking-wider text-muted uppercase">{title}</h2>
      {children}
    </section>
  );
}

function Tile({ icon: Icon, label, onClick, danger }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-20 flex-col items-center justify-center gap-1.5 rounded-2xl border border-line text-xs font-medium active:scale-[0.97] ${
        danger ? 'bg-accent/15 text-accent-strong active:bg-accent/25' : 'bg-raised active:bg-line'
      }`}
    >
      <Icon className="size-5" aria-hidden="true" />
      {label}
    </button>
  );
}

export default function Controls({ host, setHost, emit, request, settings, setSettings, onSignOut }) {
  const [confirm, setConfirm] = useState(null);
  const [notice, setNotice] = useState(null);
  const muted = Boolean(host?.muted);

  const key = (k, modifiers) => () => {
    emit('key:press', { key: k, modifiers });
    tick();
  };

  const runPower = async (item) => {
    setConfirm(null);
    try {
      await request('power', { action: item.action });
      setNotice(`${item.label} sent to your PC.`);
    } catch (err) {
      setNotice(`${item.label} failed: ${err.message}`);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      <Section title="Sound">
        <div className="flex flex-col gap-1">
          <LevelSlider
            label="Volume"
            icon={muted ? VolumeX : Volume2}
            value={host?.volume}
            onChange={(level) => {
              emit('volume:set', { level });
              setHost((h) => ({ ...h, volume: level }));
            }}
            trailing={
              <button
                type="button"
                onClick={() => {
                  emit('volume:mute', { muted: !muted });
                  setHost((h) => ({ ...h, muted: !muted }));
                }}
                className={`h-9 rounded-xl px-3 text-xs font-semibold ${muted ? 'bg-accent text-white' : 'bg-raised'}`}
              >
                {muted ? 'Muted' : 'Mute'}
              </button>
            }
          />
          {host?.brightness !== null && host?.brightness !== undefined && (
            <LevelSlider
              label="Brightness"
              icon={Sun}
              value={host.brightness}
              onChange={(level) => {
                emit('brightness:set', { level });
                setHost((h) => ({ ...h, brightness: level }));
              }}
            />
          )}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3">
          <Tile icon={SkipBack} label="Previous" onClick={key('media_prev')} />
          <Tile
            icon={Play}
            label={
              <span className="flex items-center gap-1">
                Play <Pause className="size-3" aria-hidden="true" />
              </span>
            }
            onClick={key('media_playpause')}
          />
          <Tile icon={SkipForward} label="Next" onClick={key('media_next')} />
        </div>
      </Section>

      <Section title="Shortcuts">
        <div className="grid grid-cols-2 gap-3">
          {SHORTCUTS.map((s) => (
            <Tile key={s.label} icon={s.icon} label={s.label} onClick={key(s.key, s.modifiers)} />
          ))}
        </div>
      </Section>

      <Section title="Power">
        <div className="grid grid-cols-2 gap-3">
          {POWER.map((item) => (
            <Tile
              key={item.action}
              icon={item.icon}
              label={item.label}
              danger={item.action === 'restart' || item.action === 'shutdown'}
              onClick={() => (item.confirm ? setConfirm(item) : runPower(item))}
            />
          ))}
        </div>
        {notice && <p className="mt-3 text-sm text-muted">{notice}</p>}
      </Section>

      <Section title="Settings">
        <label htmlFor="trackpad-speed" className="mb-1 block text-sm">
          Trackpad speed
        </label>
        <div className="flex items-center gap-3">
          <input
            id="trackpad-speed"
            type="range"
            min="0.5"
            max="3"
            step="0.1"
            value={settings.sensitivity}
            className="slider"
            style={{ '--fill': `${((settings.sensitivity - 0.5) / 2.5) * 100}%` }}
            onChange={(e) => setSettings({ sensitivity: Number(e.target.value) })}
          />
          <span className="w-9 shrink-0 text-right font-mono text-sm">{settings.sensitivity.toFixed(1)}</span>
        </div>

        <p className="mt-4 mb-2 text-sm">Screen quality</p>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(QUALITY_PRESETS).map(([id, preset]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSettings({ quality: id })}
              className={`h-10 rounded-xl text-sm font-medium ${
                settings.quality === id ? 'bg-accent text-white' : 'bg-raised active:bg-line'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">Use Low on mobile data.</p>

        <button
          type="button"
          onClick={onSignOut}
          className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-raised text-sm font-medium active:bg-line"
        >
          <LogOut className="size-4" aria-hidden="true" /> Sign out of this phone
        </button>
      </Section>

      {confirm && (
        <ConfirmDialog
          title={`${confirm.label} your PC?`}
          message={confirm.confirm}
          confirmLabel={confirm.label}
          onConfirm={() => runPower(confirm)}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
