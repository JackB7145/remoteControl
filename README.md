# Universal Remote

See and control your Windows PC from your phone. Stream the screen, tap to click, use your phone as a trackpad and keyboard, change volume, skip tracks, and lock, sleep, restart or shut down. Works on your home Wi-Fi, and from anywhere with [Tailscale](#use-it-from-anywhere).

It's one Node.js app on one port: the server serves the web app *and* the real-time socket, so there's one thing to start and one URL to open.

## Features

- **Live screen**: the PC's screen streamed to your phone. Tap to click, drag to move the cursor, press and hold to right-click, hold-then-drag to drag, pinch to zoom, two fingers to scroll.
- **Trackpad**: laptop-style gestures. Tap to click, two-finger tap to right-click, two-finger scroll, hold-then-drag. Speed is adjustable.
- **Keyboard**: type with your phone's keyboard (autocorrect and swipe typing work), plus Esc, Tab, the arrow keys and Ctrl/Alt/Shift/Win shortcuts (tap **Ctrl**, then **c** = Ctrl+C).
- **Controls**: volume and mute, play/pause, previous/next, show desktop, Alt+Tab, fullscreen, close window. Brightness appears on laptops (Windows can't set desktop-monitor brightness).
- **Power**: lock, sleep, restart, shut down. The risky ones ask before they act.
- **Secure by default**: a passcode, per-IP lockout after failed attempts, and strict validation of every command.
- **Installable**: add it to your home screen and it opens full-screen like an app.

## Quick start

Requirements: **Windows 10/11** and **Node.js 20.12+**.

```bat
run.bat
```

Or `npm install` and then `npm start`. (`./run.sh` also works from Git Bash.)

The first run installs dependencies, builds the web app, creates a `.env` file with a random passcode, and prints something like:

```
  Universal Remote is running

  This PC:  http://localhost:3000
  LAN (Wi-Fi)            http://192.168.1.20:3000

  Passcode: k7mq3xnp2a   (new, saved to .env)

  Scan to open http://192.168.1.20:3000 on your phone:
  ▄▄▄▄▄▄▄ ...
```

Scan the QR code (or type the URL) on your phone, enter the passcode, and you're in. The phone remembers you; change `REMOTE_PASSCODE` in `.env` to sign every device out.

> The first time, Windows Firewall asks whether Node.js may accept connections. Allow it on **private** networks.

**Add it to your home screen** for a full-screen app: Safari → Share → *Add to Home Screen*, or Chrome → ⋮ → *Add to Home screen*.

## Use it from anywhere

**Don't port-forward this on your router.** Use [Tailscale](https://tailscale.com) (free for personal use). It puts your phone and PC on a private, encrypted network that only your devices can join:

1. Install Tailscale on the PC and on your phone, and sign in to the same account on both.
2. Restart Universal Remote. It now also prints a **Tailscale** URL (`http://100.x.y.z:3000`) and puts that one in the QR code.
3. Open that URL on your phone from anywhere: mobile data, work, a friend's Wi-Fi.

Optional extras:

- Get HTTPS and a friendly name with `tailscale serve --bg 3000`, which gives you `https://<pc-name>.<tailnet>.ts.net`.
- Set `HOST=<your Tailscale IP>` in `.env` to accept connections *only* over Tailscale, not from your local network.
- On mobile data, set **Screen quality → Low** in Controls (about 6 fps at 960 px wide).

## Start automatically

```bat
npm run autostart:install
```

This registers a Windows scheduled task that starts the server, hidden, whenever you sign in, and starts it right away. Logs go to `remote.log`. Remove it with `npm run autostart:remove`.

Windows won't let normal apps send input to admin windows (Task Manager, installers, UAC prompts). To control those too, run the install from an **admin** PowerShell with `-Elevated`:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1 -Elevated
```

## Configuration

Everything is optional and lives in `.env` (see [`.env.example`](.env.example)):

| Variable | Default | What it does |
| --- | --- | --- |
| `REMOTE_PASSCODE` | generated on first run | Passcode to sign in. Changing it signs out every device. |
| `PORT` | `3000` | Port for the app and the socket. |
| `HOST` | `0.0.0.0` | Interface to listen on. Set to your Tailscale IP to allow Tailscale only. |
| `SCREEN_MAX_WIDTH` | `1280` | Default stream width in px (the phone's quality setting overrides it). |
| `SCREEN_JPEG_QUALITY` | `55` | Default JPEG quality, 10–95. |

## How it works

```
 Phone (React web app)                         Windows PC (one Node.js process, one port)
 ┌───────────────────────┐   HTTPS/HTTP        ┌──────────────────────────────────────────┐
 │ Screen · Trackpad ·   │ ─────────────────▶  │ Express: serves the built web app        │
 │ Controls · Keyboard   │   POST /api/login   │          + passcode login (rate-limited)  │
 │                       │                     │                                          │
 │                       │   Socket.IO         │ Socket.IO (token required)               │
 │  mouse / key / volume │ ─────────────────▶  │  ├─ input.js   user32 SendInput (koffi)  │
 │  ◀── JPEG frames ──── │ ◀─────────────────  │  ├─ system.js  volume, brightness, power │
 └───────────────────────┘                     │  └─ screen.js  ⇄ capture.ps1 (GDI+ JPEG) │
                                               └──────────────────────────────────────────┘
```

- **Screen streaming is pull-based.** The phone asks for a frame, draws it, then asks for the next one. A slow connection automatically gets fewer frames instead of a growing backlog. Frames come from one long-running PowerShell worker (`capture.ps1`) that captures with GDI+, scales, JPEG-encodes and writes length-prefixed binary to stdout. Starting a process per frame would cost about 1 s each; the worker takes about 80 ms per frame at 2560×1440.
- **Input** goes through `SendInput` / `SetCursorPos` in `user32.dll` via [koffi](https://koffi.dev). The server is DPI-aware, so taps line up with the screen even on scaled (125%/150%) displays. Text is sent as Unicode key events, so any language and emoji work.
- **Auth**: `/api/login` checks the passcode with a constant-time compare and locks an IP out for 5 minutes after 5 failures. It returns a token (an HMAC of the passcode) that the socket requires on connect. Every socket payload is validated: numbers are clamped, and keys, buttons and power actions come from fixed whitelists. Power commands run with fixed arguments; nothing from the phone is put into a shell command.

### Project layout

```
client/            React 19 + Vite + Tailwind web app (built into client/dist)
  src/components/  ScreenView, Trackpad, KeyboardBar, Controls, Login
server/
  src/index.js     Express + Socket.IO entry point
  src/handlers.js  Socket events and payload validation
  src/input.js     Mouse/keyboard injection (user32 via koffi)
  src/system.js    Volume, brightness, power
  src/screen.js    Screen capture worker manager
  src/capture.ps1  Screen capture worker
  test/            Unit + integration tests (node --test)
e2e/               Playwright end-to-end tests + fake-PC test server
scripts/           Autostart install/uninstall
run.bat / run.sh   One-command start
```

## Development

```bash
npm install
npm run dev     # server with auto-restart on :3000 + Vite hot reload on :5173
```

In dev, open `http://<pc-ip>:5173` on your phone. Vite forwards `/api` and the socket to the server.

## Tests

```bash
npm test            # everything below
npm run test:unit   # server (node --test) + client (Vitest), ~10 s
npm run test:e2e    # Playwright on an emulated Pixel 7 and iPhone 14, ~2 min
```

None of the tests touch your real mouse, keyboard, volume or power button. The server's devices are injected, and the tests swap in recording fakes and assert exactly what the phone would have done to the PC.

| Suite | Where | What it covers |
| --- | --- | --- |
| Server unit | `server/test/*.test.js` | Auth and lockout, frame-stream parsing, payload validation, key whitelist |
| Server integration | `server/test/app.integration.test.js` | The real Express + Socket.IO app over HTTP/WebSocket: login, token checks, every socket event, clamping, rejected payloads, multi-phone sync, binary frames. On Windows it also runs the **real** capture worker. |
| Client unit | `client/src/**/*.test.{js,jsx}` | Keyboard diffing (autocorrect, backspace, shortcuts), Controls (sliders, power confirmations), Login, App session handling |
| End-to-end | `e2e/*.spec.js` | Built app + real server with a fake PC, on two phones: sign-in, live stream, tap/double-tap/hold/drag/pinch/scroll, trackpad gestures, keyboard, controls, power confirmations, multi-phone sync, layout in portrait and landscape, and no console errors |

The e2e run saves screenshots of every screen to `e2e/screenshots/`, and the HTML report goes to `e2e/report/`. CI runs the full suite on Windows for every pull request.

## Limitations

- Windows only (input, capture and power use Windows APIs).
- Streams the **primary** monitor.
- The screen can't be captured while the PC is locked or a UAC prompt is showing (the app tells you).
- Uses JPEG frames, not a video codec. That's fine for clicking around and reading, but not for watching video smoothly. WebRTC/H.264 would be the next step.
