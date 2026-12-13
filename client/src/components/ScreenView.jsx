import { LoaderCircle, MonitorOff, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { tick } from '../lib/haptics.js';

export const QUALITY_PRESETS = {
  low: { label: 'Low', maxWidth: 960, quality: 40, fps: 6 },
  medium: { label: 'Medium', maxWidth: 1280, quality: 55, fps: 10 },
  high: { label: 'High', maxWidth: 1920, quality: 70, fps: 15 },
};

const TAP_MAX_MS = 250;
const TAP_SLOP_PX = 8;
const HOLD_MS = 450;
const DOUBLE_TAP_MS = 400;
const DOUBLE_TAP_PX = 24;
const PINCH_START_PX = 24;
const PAN_START_PX = 12;
const MAX_ZOOM = 5;
const SCROLL_GAIN = 4;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Live view of the PC's screen with direct touch control.
 *  - tap: click there (taps close together become a double-click)
 *  - drag: move the cursor (hover)
 *  - press and hold: right click · hold, then drag: click-and-drag
 *  - pinch: zoom · two-finger drag: scroll (or pan while zoomed) · two-finger tap: right click
 */
export default function ScreenView({ request, emit, active, quality }) {
  const containerRef = useRef(null);
  const layerRef = useRef(null);
  const canvasRef = useRef(null);
  const cursorRef = useRef(null);

  const view = useRef({ s: 1, tx: 0, ty: 0 });
  const fit = useRef({ x: 0, y: 0, w: 1, h: 1 });
  const frameSize = useRef({ w: 0, h: 0 });
  const cursor = useRef(null); // { nx, ny } on the remote screen

  const [status, setStatus] = useState('loading'); // loading | live | unavailable | error
  const [stats, setStats] = useState(null);
  const [zoomed, setZoomed] = useState(false);

  // ---- layout -------------------------------------------------------------

  const placeCursor = useCallback(() => {
    const el = cursorRef.current;
    const c = cursor.current;
    if (!el) return;
    if (!c || c.nx < 0 || c.nx > 1 || c.ny < 0 || c.ny > 1) {
      el.style.display = 'none';
      return;
    }
    const { s, tx, ty } = view.current;
    const f = fit.current;
    el.style.display = 'block';
    el.style.transform = `translate(${tx + s * (f.x + c.nx * f.w)}px, ${ty + s * (f.y + c.ny * f.h)}px)`;
  }, []);

  const applyView = useCallback(() => {
    const { s, tx, ty } = view.current;
    if (layerRef.current) layerRef.current.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    placeCursor();
    setZoomed(s > 1.01);
  }, [placeCursor]);

  /** Fits the frame inside the container (letterboxed) at zoom 1. */
  const layout = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const { w, h } = frameSize.current;
    if (!container || !canvas || !w || !h) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    const scale = Math.min(cw / w, ch / h);
    const f = { w: w * scale, h: h * scale, x: (cw - w * scale) / 2, y: (ch - h * scale) / 2 };
    fit.current = f;
    Object.assign(canvas.style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` });
    placeCursor();
  }, [placeCursor]);

  const resetZoom = useCallback(() => {
    view.current = { s: 1, tx: 0, ty: 0 };
    applyView();
  }, [applyView]);

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      layout();
      resetZoom();
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [layout, resetZoom]);

  // ---- frame loop ---------------------------------------------------------

  useEffect(() => {
    if (!active) return undefined;
    const preset = QUALITY_PRESETS[quality] ?? QUALITY_PRESETS.medium;
    const minInterval = 1000 / preset.fps;
    let stopped = false;
    let meter = { start: performance.now(), frames: 0, bytes: 0, latency: 0 };

    async function loop() {
      while (!stopped) {
        if (document.hidden) {
          await sleep(500);
          continue;
        }
        const started = performance.now();
        try {
          const { frame } = await request('screen:frame', { maxWidth: preset.maxWidth, quality: preset.quality }, 12_000);
          if (stopped) break;
          cursor.current = { nx: frame.cursorX / frame.screenWidth, ny: frame.cursorY / frame.screenHeight };

          if (!frame.jpeg) {
            setStatus('unavailable');
            placeCursor();
            await sleep(1000);
            continue;
          }

          const bitmap = await createImageBitmap(new Blob([frame.jpeg], { type: 'image/jpeg' }));
          if (stopped) {
            bitmap.close();
            break;
          }
          const canvas = canvasRef.current;
          if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
          }
          canvas.getContext('2d').drawImage(bitmap, 0, 0);
          bitmap.close();
          if (frameSize.current.w !== canvas.width || frameSize.current.h !== canvas.height) {
            frameSize.current = { w: canvas.width, h: canvas.height };
            layout();
          }
          placeCursor();
          setStatus('live');

          const now = performance.now();
          meter.frames += 1;
          meter.bytes += frame.jpeg.byteLength;
          meter.latency += now - started;
          if (now - meter.start >= 1000) {
            const seconds = (now - meter.start) / 1000;
            setStats({
              fps: meter.frames / seconds,
              kbps: (meter.bytes * 8) / 1000 / seconds,
              latency: meter.latency / meter.frames,
            });
            meter = { start: now, frames: 0, bytes: 0, latency: 0 };
          }
        } catch {
          if (stopped) break;
          setStatus('error');
          await sleep(1500);
          continue;
        }
        await sleep(Math.max(0, minInterval - (performance.now() - started)));
      }
    }

    loop();
    return () => {
      stopped = true;
    };
  }, [active, quality, request, layout, placeCursor]);

  // ---- gestures -----------------------------------------------------------

  useEffect(() => {
    const el = containerRef.current;
    const pointers = new Map();
    let gesture = null;
    let lastTap = null; // { time, x, y, nx, ny } for double-click snapping
    let pendingMove = null;
    let raf = 0;
    let scrollAcc = 0;

    const local = (e) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    /** Container point -> fraction of the remote screen. */
    const normalize = ({ x, y }) => {
      const { s, tx, ty } = view.current;
      const f = fit.current;
      return { nx: clamp(((x - tx) / s - f.x) / f.w, 0, 1), ny: clamp(((y - ty) / s - f.y) / f.h, 0, 1) };
    };
    const ready = () => frameSize.current.w > 0;

    const flush = () => {
      raf = 0;
      if (pendingMove) {
        emit('mouse:moveTo', { x: pendingMove.nx, y: pendingMove.ny });
        pendingMove = null;
      }
      const sy = Math.trunc(scrollAcc);
      if (sy) {
        emit('mouse:scroll', { dy: sy });
        scrollAcc -= sy;
      }
    };
    const moveCursor = (n, immediate = false) => {
      cursor.current = n; // optimistic: show it before the next frame arrives
      placeCursor();
      pendingMove = n;
      if (immediate) flush();
      else if (!raf) raf = requestAnimationFrame(flush);
    };
    const click = (n, button = 'left') => {
      moveCursor(n, true);
      emit('mouse:button', { button, action: 'click' });
      tick();
    };

    const centroid = () => {
      const [a, b] = [...pointers.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    };

    const onDown = (e) => {
      // Taps on overlaid controls (the Fit button) belong to them, not to the PC.
      if (!ready() || e.target.closest('button')) return;
      try {
        el.setPointerCapture(e.pointerId); // keep receiving moves if the finger leaves the element
      } catch {
        // Synthetic or already-released pointers can't be captured; tracking still works.
      }
      const p = local(e);
      pointers.set(e.pointerId, { ...p, sx: p.x, sy: p.y });

      if (pointers.size === 1) {
        gesture = { type: 'single', start: performance.now(), origin: p, moved: false, held: false, dragging: false };
        gesture.hold = setTimeout(() => {
          if (gesture?.type === 'single' && !gesture.moved) {
            gesture.held = true;
            tick(20);
          }
        }, HOLD_MS);
      } else if (pointers.size === 2) {
        if (gesture?.type === 'single') {
          clearTimeout(gesture.hold);
          if (gesture.dragging) emit('mouse:button', { button: 'left', action: 'up' });
        }
        const c = centroid();
        gesture = { type: 'two', start: performance.now(), c0: c, last: c, view0: { ...view.current }, mode: null };
      }
    };

    const onMove = (e) => {
      const p = pointers.get(e.pointerId);
      if (!p || !gesture) return;
      Object.assign(p, local(e));

      if (gesture.type === 'single') {
        if (!gesture.moved) {
          if (Math.hypot(p.x - p.sx, p.y - p.sy) < TAP_SLOP_PX) return;
          gesture.moved = true;
          clearTimeout(gesture.hold);
          if (gesture.held) {
            moveCursor(normalize(gesture.origin), true);
            emit('mouse:button', { button: 'left', action: 'down' });
            gesture.dragging = true;
          }
        }
        moveCursor(normalize(p));
        return;
      }

      if (gesture.type !== 'two' || pointers.size !== 2) return;
      const c = centroid();
      const g = gesture;
      if (!g.mode) {
        if (Math.abs(c.d - g.c0.d) > PINCH_START_PX) g.mode = 'zoom';
        else if (Math.hypot(c.x - g.c0.x, c.y - g.c0.y) > PAN_START_PX) g.mode = view.current.s > 1.01 ? 'zoom' : 'scroll';
        if (g.mode === 'scroll') moveCursor(normalize(g.c0), true); // scroll the window under the fingers
      }

      if (g.mode === 'zoom') {
        const { s: s0, tx: tx0, ty: ty0 } = g.view0;
        const s = clamp(s0 * (c.d / g.c0.d), 1, MAX_ZOOM);
        // Keep the content point that started under the fingers under them.
        const kx = (g.c0.x - tx0) / s0;
        const ky = (g.c0.y - ty0) / s0;
        const cw = el.clientWidth;
        const ch = el.clientHeight;
        view.current = {
          s,
          tx: clamp(c.x - kx * s, cw - cw * s, 0),
          ty: clamp(c.y - ky * s, ch - ch * s, 0),
        };
        applyView();
      } else if (g.mode === 'scroll') {
        scrollAcc += (c.y - g.last.y) * SCROLL_GAIN;
        if (!raf) raf = requestAnimationFrame(flush);
      }
      g.last = c;
    };

    const onEnd = (e, cancelled) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      const g = gesture;
      if (!g) return;

      if (g.type === 'single' && pointers.size === 0) {
        clearTimeout(g.hold);
        gesture = null;
        if (g.dragging) {
          flush();
          emit('mouse:button', { button: 'left', action: 'up' });
        } else if (g.moved) {
          flush();
        } else if (!cancelled && g.held) {
          click(normalize(g.origin), 'right');
        } else if (!cancelled && performance.now() - g.start <= TAP_MAX_MS) {
          // A second tap near the first reuses its exact point so Windows sees a double-click.
          const now = performance.now();
          let n = normalize(g.origin);
          if (lastTap && now - lastTap.time < DOUBLE_TAP_MS && Math.hypot(g.origin.x - lastTap.x, g.origin.y - lastTap.y) < DOUBLE_TAP_PX) {
            n = { nx: lastTap.nx, ny: lastTap.ny };
          }
          click(n);
          lastTap = { time: now, x: g.origin.x, y: g.origin.y, ...n };
        }
      } else if (g.type === 'two') {
        if (!cancelled && !g.mode && performance.now() - g.start <= TAP_MAX_MS) click(normalize(g.c0), 'right');
        if (view.current.s < 1.05) resetZoom();
        flush();
        // Ignore the remaining finger until everything is lifted.
        gesture = pointers.size > 0 ? { type: 'done' } : null;
      } else if (pointers.size === 0) {
        gesture = null;
      }
    };
    const onUp = (e) => onEnd(e, false);
    const onCancel = (e) => onEnd(e, true);

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      cancelAnimationFrame(raf);
      if (gesture?.dragging) emit('mouse:button', { button: 'left', action: 'up' });
    };
  }, [emit, applyView, placeCursor, resetZoom]);

  // ---- render -------------------------------------------------------------

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-black" style={{ touchAction: 'none' }}>
      <div ref={layerRef} className="absolute inset-0 origin-top-left will-change-transform">
        <canvas ref={canvasRef} className="absolute" />
      </div>

      <svg
        ref={cursorRef}
        data-testid="remote-cursor"
        className="pointer-events-none absolute top-0 left-0 hidden drop-shadow"
        width="18"
        height="18"
        viewBox="0 0 18 18"
        aria-hidden="true"
      >
        <path d="M1 1 L1 15 L5 11 L8 17 L10.5 16 L7.5 10 L13 10 Z" fill="#fff" stroke="#000" strokeWidth="1.2" />
      </svg>

      {status !== 'live' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 p-6 text-center text-sm text-muted">
          {status === 'loading' && (
            <>
              <LoaderCircle className="size-7 animate-spin text-accent" />
              <span>Starting screen stream…</span>
            </>
          )}
          {status === 'unavailable' && (
            <>
              <MonitorOff className="size-7" />
              <span>The screen can&apos;t be captured right now. The PC may be locked or showing an admin prompt.</span>
            </>
          )}
          {status === 'error' && (
            <>
              <LoaderCircle className="size-7 animate-spin" />
              <span>Lost the stream. Retrying…</span>
            </>
          )}
        </div>
      )}

      {stats && status === 'live' && (
        <div className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/60 px-2 py-1 font-mono text-[10px] text-white/70">
          {stats.fps.toFixed(1)} fps · {Math.round(stats.latency)} ms · {Math.round(stats.kbps)} kb/s
        </div>
      )}

      {zoomed && (
        <button
          type="button"
          onClick={resetZoom}
          className="absolute top-2 right-2 flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs font-medium"
        >
          <ZoomOut className="size-3.5" /> Fit
        </button>
      )}
    </div>
  );
}
