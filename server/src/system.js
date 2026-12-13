// Volume, brightness and power actions on the host PC.
import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import loudness from 'loudness';

const run = promisify(execFile);

function powershell(command) {
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true,
    timeout: 15_000,
  });
}

/**
 * Wraps an async setter so a burst of calls (a slider being dragged) runs at most
 * one at a time, always finishing on the most recent value. Calls never throw.
 */
export function latestOnly(fn, onError = (err) => console.error(err.message)) {
  let running = false;
  let pending = null;

  return function invoke(value) {
    if (running) {
      pending = { value };
      return;
    }
    running = true;
    Promise.resolve()
      .then(() => fn(value))
      .catch(onError)
      .finally(() => {
        running = false;
        if (pending) {
          const next = pending.value;
          pending = null;
          invoke(next);
        }
      });
  };
}

// Brightness uses WMI, which only exists for built-in (laptop) panels.
// Desktop monitors report "not supported", so the client hides the control.
let brightnessSupported = null;

async function getBrightness() {
  if (process.platform !== 'win32' || brightnessSupported === false) return null;
  try {
    const { stdout } = await powershell(
      '(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness',
    );
    const level = Number.parseInt(stdout.trim(), 10);
    brightnessSupported = Number.isFinite(level);
    return brightnessSupported ? level : null;
  } catch {
    brightnessSupported = false;
    return null;
  }
}

async function setBrightnessNow(level) {
  if (brightnessSupported === false) return;
  await powershell(
    'Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | ' +
      `Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = ${level} } | Out-Null`,
  );
}

const POWER_COMMANDS = {
  lock: ['rundll32.exe', ['user32.dll,LockWorkStation']],
  sleep: ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']],
  restart: ['shutdown.exe', ['/r', '/t', '0']],
  shutdown: ['shutdown.exe', ['/s', '/t', '0']],
};

export const POWER_ACTIONS = Object.freeze(Object.keys(POWER_COMMANDS));

export const system = {
  async getState() {
    const [volume, muted, brightness] = await Promise.all([
      loudness.getVolume().catch(() => null),
      loudness.getMuted().catch(() => null),
      getBrightness(),
    ]);
    return { hostname: os.hostname(), volume, muted, brightness };
  },

  setVolume: latestOnly((level) => loudness.setVolume(level)),
  setMuted: latestOnly((muted) => loudness.setMuted(muted)),
  setBrightness: latestOnly(setBrightnessNow),

  /** Runs a whitelisted power action. Arguments are fixed; nothing from the client is interpolated. */
  power(action) {
    const [file, args] = POWER_COMMANDS[action];
    execFile(file, args, { windowsHide: true }, (err) => {
      if (err) console.error(`Power action "${action}" failed: ${err.message}`);
    });
  },
};
