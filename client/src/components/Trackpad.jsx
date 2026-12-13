import { useEffect, useRef } from 'react';
import { tick } from '../lib/haptics.js';

const TAP_MAX_MS = 250;
const TAP_SLOP_PX = 8;
const HOLD_MS = 450;
const SCROLL_GAIN = 4; // finger px -> wheel units (120 = one notch)

/**
 * Laptop-style trackpad.
 *  - 1 finger drag: move the cursor (with acceleration)
 *  - tap: left click · 2-finger tap: right click · 3-finger tap: middle click
 *  - 2 finger drag: scroll (natural direction)
 *  - press and hold, then drag: click-and-drag · hold and release: right click
 */
export default function Trackpad({ emit, sensitivity }) {
  const surfaceRef = useRef(null);
  const sensitivityRef = useRef(sensitivity);
  sensitivityRef.current = sensitivity;

  useEffect(() => {
    const el = surfaceRef.current;
    const pointers = new Map();
    const acc = { dx: 0, dy: 0, sx: 0, sy: 0 };
    let gesture = null;
    let raf = 0;

    // Send whole pixels / wheel units once per frame and keep the fractions for next time.
    const flush = () => {
      raf = 0;
      const dx = Math.trunc(acc.dx);
      const dy = Math.trunc(acc.dy);
      if (dx || dy) {
        emit('mouse:move', { dx, dy });
        acc.dx -= dx;
        acc.dy -= dy;
      }
      const sx = Math.trunc(acc.sx);
      const sy = Math.trunc(acc.sy);
      if (sx || sy) {
        emit('mouse:scroll', { dx: sx, dy: sy });
        acc.sx -= sx;
        acc.sy -= sy;
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(flush);
    };

    const onDown = (e) => {
      try {
        el.setPointerCapture(e.pointerId); // keep receiving moves if the finger leaves the element
      } catch {
        // Synthetic or already-released pointers can't be captured; tracking still works.
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });

      if (pointers.size === 1) {
        gesture = { start: performance.now(), fingers: 1, moved: false, held: false, dragging: false, hold: 0 };
        gesture.hold = setTimeout(() => {
          if (gesture && !gesture.moved && pointers.size === 1) {
            gesture.held = true;
            tick(20);
          }
        }, HOLD_MS);
      } else if (gesture) {
        gesture.fingers = Math.max(gesture.fingers, pointers.size);
        clearTimeout(gesture.hold);
      }
    };

    const onMove = (e) => {
      const p = pointers.get(e.pointerId);
      if (!p || !gesture) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;

      if (!gesture.moved) {
        if (Math.hypot(p.x - p.sx, p.y - p.sy) < TAP_SLOP_PX) return;
        gesture.moved = true;
        clearTimeout(gesture.hold);
        if (gesture.held && pointers.size === 1) {
          gesture.dragging = true;
          emit('mouse:button', { button: 'left', action: 'down' });
        }
      }

      if (pointers.size >= 2) {
        // Each finger reports its own moves; averaging gives the centroid's motion.
        acc.sx += (dx / pointers.size) * SCROLL_GAIN;
        acc.sy += (dy / pointers.size) * SCROLL_GAIN;
      } else if (gesture.fingers === 1) {
        const speed = Math.hypot(dx, dy);
        const gain = sensitivityRef.current * (1 + Math.min(speed, 40) * 0.05);
        acc.dx += dx * gain;
        acc.dy += dy * gain;
      }
      schedule();
    };

    const onEnd = (e, cancelled) => {
      if (!pointers.delete(e.pointerId) || !gesture || pointers.size > 0) return;
      const g = gesture;
      gesture = null;
      clearTimeout(g.hold);
      flush();

      if (g.dragging) {
        emit('mouse:button', { button: 'left', action: 'up' });
      } else if (!cancelled && !g.moved) {
        if (g.held) {
          emit('mouse:button', { button: 'right', action: 'click' });
        } else if (performance.now() - g.start <= TAP_MAX_MS) {
          const button = g.fingers === 1 ? 'left' : g.fingers === 2 ? 'right' : 'middle';
          emit('mouse:button', { button, action: 'click' });
          tick();
        }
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
  }, [emit]);

  const click = (button) => () => {
    emit('mouse:button', { button, action: 'click' });
    tick();
  };

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div
        ref={surfaceRef}
        data-testid="trackpad-surface"
        className="relative flex flex-1 items-center justify-center rounded-3xl border border-line bg-surface"
        style={{ touchAction: 'none' }}
      >
        <div className="pointer-events-none max-w-64 text-center text-sm leading-relaxed text-muted">
          <p className="mb-2 font-medium text-white/70">Trackpad</p>
          <p>Drag to move · Tap to click</p>
          <p>Two fingers: scroll · tap for right click</p>
          <p>Hold, then drag to drag</p>
        </div>
      </div>
      <div className="grid h-16 grid-cols-2 gap-3">
        <button
          type="button"
          onClick={click('left')}
          className="rounded-2xl border border-line bg-raised text-sm font-medium active:bg-line"
        >
          Left click
        </button>
        <button
          type="button"
          onClick={click('right')}
          className="rounded-2xl border border-line bg-raised text-sm font-medium active:bg-line"
        >
          Right click
        </button>
      </div>
    </div>
  );
}
