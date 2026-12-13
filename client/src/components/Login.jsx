import { LoaderCircle, Power } from 'lucide-react';
import { useState } from 'react';
import { login } from '../lib/api.js';

export default function Login({ onToken, notice }) {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState(notice ?? null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!passcode.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      onToken(await login(passcode.trim()));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-full items-center justify-center p-6 pt-safe pb-safe">
      <form onSubmit={submit} className="w-full max-w-sm">
        <div className="mx-auto mb-6 flex size-16 items-center justify-center rounded-2xl bg-accent">
          <Power className="size-8 text-white" strokeWidth={2.5} aria-hidden="true" />
        </div>
        <h1 className="text-center text-2xl font-semibold">Universal Remote</h1>
        <p className="mt-2 mb-8 text-center text-sm text-muted">
          Enter the passcode shown in your PC&apos;s terminal (it&apos;s also in the project&apos;s <code>.env</code> file).
        </p>

        <label htmlFor="passcode" className="sr-only">
          Passcode
        </label>
        <input
          id="passcode"
          type="password"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          placeholder="Passcode"
          autoComplete="current-password"
          autoCapitalize="off"
          autoFocus
          className="h-14 w-full rounded-2xl border border-line bg-surface px-4 text-lg outline-none placeholder:text-muted focus:border-accent"
        />
        {error && (
          <p role="alert" className="mt-3 text-sm text-accent-strong">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !passcode.trim()}
          className="mt-4 flex h-14 w-full items-center justify-center rounded-2xl bg-accent text-lg font-semibold text-white active:bg-accent-strong disabled:opacity-50"
        >
          {busy ? <LoaderCircle className="size-6 animate-spin" aria-label="Signing in" /> : 'Connect'}
        </button>
      </form>
    </main>
  );
}
