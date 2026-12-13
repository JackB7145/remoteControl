import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import qrcode from 'qrcode-terminal';
import { Server } from 'socket.io';
import { createAuth } from './auth.js';
import { config } from './config.js';
import { registerHandlers } from './handlers.js';
import { input } from './input.js';
import { ScreenCapture } from './screen.js';
import { system } from './system.js';

const auth = createAuth(config.passcode);
const screen = new ScreenCapture(config.screen);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '4kb' }));

app.post('/api/login', (req, res) => {
  const result = auth.login(req.ip ?? req.socket.remoteAddress, req.body?.passcode);
  if (result.ok) return res.json({ token: result.token });
  if (result.retryAfter) res.set('Retry-After', String(result.retryAfter));
  res.status(result.status).json({ error: result.error, retryAfter: result.retryAfter });
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

const indexHtml = path.join(config.clientDist, 'index.html');
if (fs.existsSync(indexHtml)) {
  app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
  // Single-page app: anything that isn't an API route or a static file gets index.html.
  app.use((req, res, next) => (req.method === 'GET' && !req.path.startsWith('/api/') ? res.sendFile(indexHtml) : next()));
} else {
  app.get('/', (_req, res) =>
    res.status(503).type('text').send('The web client has not been built yet. Run "npm start" (or "npm run build") from the project root.'),
  );
}

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 64 * 1024 });

io.use((socket, next) => (auth.verifyToken(socket.handshake.auth?.token) ? next() : next(new Error('unauthorized'))));

io.on('connection', (socket) => {
  console.log(`Connected: ${socket.handshake.address} (${io.engine.clientsCount} open)`);
  registerHandlers(io, socket, { input, system, screen });
  socket.on('disconnect', (reason) => console.log(`Disconnected: ${socket.handshake.address} (${reason})`));
});

/** LAN and Tailscale addresses this machine can be reached on. */
function reachableUrls() {
  const urls = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const addr of addresses ?? []) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      const [a, b] = addr.address.split('.').map(Number);
      const tailscale = /tailscale/i.test(name) || (a === 100 && b >= 64 && b <= 127);
      urls.push({ url: `http://${addr.address}:${config.port}`, label: tailscale ? 'Tailscale (anywhere)' : `LAN (${name})` });
    }
  }
  return urls.sort((x, y) => Number(y.label.startsWith('Tailscale')) - Number(x.label.startsWith('Tailscale')));
}

function printBanner() {
  const urls = reachableUrls();
  console.log('\n  Universal Remote is running\n');
  console.log(`  This PC:  http://localhost:${config.port}`);
  for (const { url, label } of urls) console.log(`  ${label.padEnd(22)} ${url}`);
  console.log(`\n  Passcode: ${config.passcode}${config.passcodeGenerated ? '   (new, saved to .env)' : ''}`);
  if (!input.available) console.log('\n  Note: mouse/keyboard/screen control only works on Windows.');
  if (urls.length) {
    console.log(`\n  Scan to open ${urls[0].url} on your phone:\n`);
    qrcode.generate(urls[0].url, { small: true }, (code) => console.log(code.replace(/^/gm, '  ')));
  }
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Is Universal Remote already running? (Set PORT in .env to change it.)`);
    process.exit(1);
  }
  throw err;
});

server.listen(config.port, config.host, printBanner);

function shutdown() {
  screen.stop();
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
