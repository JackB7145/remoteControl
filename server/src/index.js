import os from 'node:os';
import qrcode from 'qrcode-terminal';
import { createApp } from './app.js';
import { config } from './config.js';
import { input } from './input.js';
import { ScreenCapture } from './screen.js';
import { system } from './system.js';

const { server, close } = createApp({
  passcode: config.passcode,
  clientDist: config.clientDist,
  input,
  system,
  screen: new ScreenCapture(config.screen),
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
  close().then(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
