// Test server for the Playwright suite: the real app and socket handlers, but
// wired to recording fakes so tests can tap and type freely without touching this PC.
// Extra /__test routes let tests read and reset what the "PC" received.
import path from 'node:path';
import { createApp } from '../server/src/app.js';
import { createFakes } from '../server/test/helpers/fakes.js';

export const E2E_PORT = Number(process.env.E2E_PORT || 4310);
export const E2E_PASSCODE = 'e2e-passcode';

const fakes = createFakes();
const { server } = createApp({
  passcode: E2E_PASSCODE,
  clientDist: path.join(import.meta.dirname, '..', 'client', 'dist'),
  ...fakes,
  powerDelayMs: 0,
  authOptions: { maxFailures: 1000 },
  logger: { log() {}, error() {} },
  extendApp(app) {
    app.get('/__test/events', (_req, res) => res.json(fakes.events));
    app.get('/__test/frames', (_req, res) => res.json({ frames: fakes.screen.frames, lastRequest: fakes.screen.lastRequest }));
    app.post('/__test/reset', (_req, res) => {
      fakes.reset();
      res.json({ ok: true });
    });
    app.post('/__test/screen/:mode', (req, res) => {
      fakes.setScreenMode(req.params.mode);
      res.json({ ok: true });
    });
  },
});

server.listen(E2E_PORT, '127.0.0.1', () => console.log(`e2e server on http://127.0.0.1:${E2E_PORT}`));
