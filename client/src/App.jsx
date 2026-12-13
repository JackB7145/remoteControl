import { Keyboard, Monitor, MousePointer2, SlidersHorizontal, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useState } from 'react';
import Controls from './components/Controls.jsx';
import KeyboardBar from './components/KeyboardBar.jsx';
import Login from './components/Login.jsx';
import ScreenView from './components/ScreenView.jsx';
import Trackpad from './components/Trackpad.jsx';
import { load, save } from './lib/storage.js';
import { useRemote } from './lib/useRemote.js';

const TABS = [
  { id: 'screen', label: 'Screen', icon: Monitor },
  { id: 'trackpad', label: 'Trackpad', icon: MousePointer2 },
  { id: 'controls', label: 'Controls', icon: SlidersHorizontal },
];

const DEFAULT_SETTINGS = { sensitivity: 1.4, quality: 'medium' };

const STATUS = {
  connected: { label: 'Connected', dot: 'bg-emerald-400', Icon: Wifi },
  connecting: { label: 'Connecting…', dot: 'bg-amber-400 animate-pulse', Icon: Wifi },
  disconnected: { label: 'Offline', dot: 'bg-accent', Icon: WifiOff },
};

function Remote({ token, onSignOut, onUnauthorized }) {
  const { status, host, setHost, emit, request } = useRemote(token, onUnauthorized);
  const [tab, setTabState] = useState(() => load('tab', 'screen'));
  const [keyboard, setKeyboard] = useState(false);
  const [settings, setSettingsState] = useState(() => ({ ...DEFAULT_SETTINGS, ...load('settings', {}) }));

  const setTab = (id) => {
    setTabState(id);
    save('tab', id);
    if (id === 'controls') setKeyboard(false);
  };
  const setSettings = (patch) =>
    setSettingsState((prev) => {
      const next = { ...prev, ...patch };
      save('settings', next);
      return next;
    });

  const { label, dot, Icon } = STATUS[status];

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-line bg-surface px-4 pt-safe pb-2 short:pt-1 short:pb-1">
        <span className={`size-2.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{host?.hostname ?? 'Universal Remote'}</p>
          <p className="flex items-center gap-1 text-xs text-muted short:sr-only">
            <Icon className="size-3" aria-hidden="true" /> {label}
          </p>
        </div>
        {tab !== 'controls' && (
          <button
            type="button"
            onClick={() => setKeyboard((k) => !k)}
            aria-pressed={keyboard}
            aria-label="Keyboard"
            className={`flex size-10 items-center justify-center rounded-xl short:size-8 ${keyboard ? 'bg-accent text-white' : 'bg-raised'}`}
          >
            <Keyboard className="size-5" />
          </button>
        )}
      </header>

      <main className="relative min-h-0 flex-1">
        {/* Kept mounted (just hidden) so switching tabs doesn't restart the stream from scratch. */}
        <div className={tab === 'screen' ? 'h-full' : 'hidden'}>
          <ScreenView request={request} emit={emit} active={tab === 'screen' && status === 'connected'} quality={settings.quality} />
        </div>
        {tab === 'trackpad' && <Trackpad emit={emit} sensitivity={settings.sensitivity} />}
        {tab === 'controls' && (
          <Controls
            host={host}
            setHost={setHost}
            emit={emit}
            request={request}
            settings={settings}
            setSettings={setSettings}
            onSignOut={onSignOut}
          />
        )}
      </main>

      {keyboard && tab !== 'controls' && <KeyboardBar emit={emit} />}

      <nav className="grid grid-cols-3 border-t border-line bg-surface pt-1 pb-safe">
        {TABS.map(({ id, label: tabLabel, icon: TabIcon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            aria-current={tab === id ? 'page' : undefined}
            className={`flex min-h-11 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium short:flex-row short:gap-1.5 short:py-0 ${
              tab === id ? 'text-accent-strong' : 'text-muted'
            }`}
          >
            <TabIcon className="size-5" aria-hidden="true" />
            {tabLabel}
          </button>
        ))}
      </nav>
    </div>
  );
}

export default function App() {
  const [token, setTokenState] = useState(() => load('token', null));
  const [notice, setNotice] = useState(null);

  const setToken = useCallback((next) => {
    setTokenState(next);
    save('token', next);
  }, []);

  const signOut = useCallback(() => {
    setNotice(null);
    setToken(null);
  }, [setToken]);

  const unauthorized = useCallback(() => {
    setNotice('Your session expired or the passcode changed. Sign in again.');
    setToken(null);
  }, [setToken]);

  if (!token) return <Login onToken={setToken} notice={notice} />;
  return <Remote token={token} onSignOut={signOut} onUnauthorized={unauthorized} />;
}
