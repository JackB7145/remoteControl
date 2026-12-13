import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import { createAuth } from './auth.js';
import { registerHandlers } from './handlers.js';

/**
 * Builds the HTTP server, web app and Socket.IO channel.
 *
 * Devices are injected (`input`, `system`, `screen`) so tests can swap in fakes
 * without touching the real mouse, speakers or power button.
 *
 * @param {object} options
 * @param {string} options.passcode
 * @param {string} options.clientDist  directory of the built web app
 * @param {object} options.input
 * @param {object} options.system
 * @param {object} options.screen
 * @param {object} [options.authOptions]  forwarded to createAuth (rate-limit tuning)
 * @param {number} [options.powerDelayMs]  delay before a power action runs, so the ack reaches the phone first
 * @param {(app: import('express').Express) => void} [options.extendApp]  extra routes, mounted before the SPA fallback
 * @param {Pick<Console, 'log' | 'error'>} [options.logger]
 */
export function createApp({ passcode, clientDist, input, system, screen, authOptions, powerDelayMs, extendApp, logger = console }) {
  const auth = createAuth(passcode, authOptions);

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

  extendApp?.(app);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  const indexHtml = path.join(clientDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    // Single-page app: any other GET that isn't a static file gets index.html.
    app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(indexHtml) : next()));
  } else {
    app.get('/', (_req, res) =>
      res
        .status(503)
        .type('text')
        .send('The web client has not been built yet. Run "npm start" (or "npm run build") from the project root.'),
    );
  }

  const server = http.createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 64 * 1024 });

  io.use((socket, next) => (auth.verifyToken(socket.handshake.auth?.token) ? next() : next(new Error('unauthorized'))));

  io.on('connection', (socket) => {
    logger.log(`Connected: ${socket.handshake.address} (${io.engine.clientsCount} open)`);
    registerHandlers(io, socket, { input, system, screen, logger, powerDelayMs });
    socket.on('disconnect', (reason) => logger.log(`Disconnected: ${socket.handshake.address} (${reason})`));
  });

  /** Stops accepting connections and resolves once the server has closed. */
  function close() {
    screen.stop?.();
    io.close();
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }

  return { app, server, io, auth, close };
}
