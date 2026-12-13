// Screen streaming: a persistent PowerShell worker captures frames on demand.
// Clients pull one frame at a time, so a slow connection simply gets fewer frames.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { FrameReader } from './frameReader.js';

const SCRIPT = path.join(import.meta.dirname, 'capture.ps1');
const FRAME_TIMEOUT_MS = 10_000;
const MAX_QUEUED = 4;

export class ScreenCapture {
  /** @type {{ proc: import('node:child_process').ChildProcess, waiters: any[] } | null} */
  #worker = null;
  #idleTimer = null;

  constructor({ maxWidth, quality, idleMs = 30_000 }) {
    this.defaults = { maxWidth, quality };
    this.idleMs = idleMs;
  }

  get available() {
    return process.platform === 'win32';
  }

  #start() {
    const proc = spawn(
      'powershell.exe',
      [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT,
        '-DefaultMaxWidth', String(this.defaults.maxWidth), '-DefaultQuality', String(this.defaults.quality),
      ],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    const worker = { proc, waiters: [] };
    const reader = new FrameReader();

    proc.stdout.on('data', (chunk) => {
      let frames;
      try {
        frames = reader.push(chunk);
      } catch (err) {
        console.error(`Screen capture: ${err.message}`);
        proc.kill();
        return;
      }
      for (const frame of frames) {
        const waiter = worker.waiters.shift();
        if (!waiter) continue;
        clearTimeout(waiter.timer);
        waiter.resolve(frame);
      }
    });
    proc.stderr.on('data', (chunk) => console.error(`Screen capture: ${chunk.toString().trim()}`));
    proc.stdin.on('error', () => {}); // surfaced through 'exit' instead
    proc.on('error', (err) => console.error(`Screen capture failed to start: ${err.message}`));
    proc.on('exit', () => {
      if (this.#worker === worker) this.#worker = null;
      for (const waiter of worker.waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error('Screen capture stopped'));
      }
    });

    this.#worker = worker;
    return worker;
  }

  /** Captures one frame. Resolves with { jpeg: Buffer|null, screenWidth, screenHeight, cursorX, cursorY }. */
  frame({ maxWidth = this.defaults.maxWidth, quality = this.defaults.quality } = {}) {
    if (!this.available) return Promise.reject(new Error('Screen capture is only supported on Windows'));
    const worker = this.#worker ?? this.#start();
    if (worker.waiters.length >= MAX_QUEUED) return Promise.reject(new Error('Screen capture is busy'));

    clearTimeout(this.#idleTimer);
    this.#idleTimer = setTimeout(() => this.stop(), this.idleMs);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        console.error('Screen capture timed out; restarting worker');
        worker.proc.kill();
      }, FRAME_TIMEOUT_MS);
      worker.waiters.push({ resolve, reject, timer });
      worker.proc.stdin.write(`frame ${Math.round(maxWidth)} ${Math.round(quality)}\n`);
    });
  }

  /** Stops the worker (it restarts on the next frame request). */
  stop() {
    clearTimeout(this.#idleTimer);
    const worker = this.#worker;
    if (!worker) return;
    this.#worker = null;
    worker.proc.stdin.end('quit\n');
    setTimeout(() => worker.proc.exitCode === null && worker.proc.kill(), 2000).unref();
  }
}
