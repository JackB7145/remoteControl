import { test as base, expect } from '@playwright/test';

export const PASSCODE = 'e2e-passcode';
export { expect };

/**
 * Every test starts with a clean fake PC and fails if the page logs an error
 * or throws, so broken UI can't hide behind passing assertions.
 */
export const test = base.extend({
  pc: async ({ request }, use) => {
    await request.post('/__test/reset');
    const pc = {
      async events(type) {
        const all = await (await request.get('/__test/events')).json();
        return type ? all.filter((e) => e.type === type) : all;
      },
      async frames() {
        return (await request.get('/__test/frames')).json();
      },
      setScreen: (mode) => request.post(`/__test/screen/${mode}`),
    };
    await use(pc);
  },

  page: async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      // Browsers log every non-2xx response; a refused passcode (401) or lockout (429) is expected.
      const url = msg.location()?.url ?? '';
      if (/status of (401|429)/.test(msg.text()) && url.endsWith('/api/login')) return;
      problems.push(`console.error: ${msg.text()} (${url})`);
    });
    await use(page);
    expect(problems, 'no errors in the browser console').toEqual([]);
  },
});

export async function signIn(page) {
  await page.goto('/');
  await page.getByLabel('Passcode').fill(PASSCODE);
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('Connected')).toBeVisible();
}

/** Waits until the fixture frame has been drawn on the canvas. */
export async function waitForStream(page) {
  await expect.poll(() => page.locator('canvas').evaluate((c) => c.width), { timeout: 10_000 }).toBe(1280);
  await expect(page.getByText('Starting screen stream…')).toBeHidden();
}

export async function openTab(page, name) {
  await page.getByRole('button', { name, exact: true }).click();
}

/** Point at fractions (fx, fy) of an element's on-screen box. */
export async function pointIn(locator, fx, fy) {
  const box = await locator.boundingBox();
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Multi-touch for gesture tests.
 *  - Chromium: real touch input through the DevTools Protocol, which the browser
 *    turns into pointer events exactly as on an Android phone.
 *  - WebKit: no DevTools touch input, so touch-type PointerEvents are dispatched
 *    in the page instead. That exercises the same gesture code in Safari's engine.
 */
export async function touch(page) {
  const send = page.context().browser().browserType().name() === 'chromium' ? await cdpSender(page) : pointerSender(page);
  const api = {
    down: (...points) => send('touchStart', points),
    move: (...points) => send('touchMove', points),
    up: () => send('touchEnd', []),
    sleep,
    /** Moves every finger from `from[i]` to `to[i]` in small steps. */
    async glide(from, to, { steps = 12, stepMs = 16 } = {}) {
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        await api.move(...from.map((p, i) => ({ x: p.x + (to[i].x - p.x) * t, y: p.y + (to[i].y - p.y) * t })));
        await sleep(stepMs);
      }
    },
    async tap(...points) {
      await api.down(...points);
      await sleep(40);
      await api.up();
    },
    async drag(from, to, options) {
      await api.down(from);
      await api.glide([from], [to], options);
      await api.up();
    },
  };
  return api;
}

async function cdpSender(page) {
  const cdp = await page.context().newCDPSession(page);
  return (type, points) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i, radiusX: 4, radiusY: 4, force: 1 })),
    });
}

function pointerSender(page) {
  let active = []; // [{ id, x, y, target }]
  return (type, points) =>
    page.evaluate(
      ({ type, points, active }) => {
        const fire = (name, p, target) =>
          target.dispatchEvent(
            new PointerEvent(name, {
              pointerId: 100 + p.id,
              pointerType: 'touch',
              isPrimary: p.id === 0,
              clientX: p.x,
              clientY: p.y,
              bubbles: true,
              cancelable: true,
              composed: true,
            }),
          );
        const targetOf = (p) => document.elementFromPoint(p.x, p.y) ?? document.body;
        // Each finger keeps sending to the element it started on, like pointer capture.
        const started = (window.__e2eTouchTargets ??= new Map());
        const next = points.map((p, id) => ({ id, x: p.x, y: p.y }));
        if (type === 'touchStart') {
          return next.map((p) => {
            const target = targetOf(p);
            started.set(p.id, target);
            fire('pointerdown', p, target);
            return p;
          });
        }
        const startedOn = (id) => started.get(id) ?? document.body;
        if (type === 'touchMove') {
          for (const p of next) fire('pointermove', p, startedOn(p.id));
          return next;
        }
        for (const p of active) {
          fire('pointerup', p, startedOn(p.id));
          started.delete(p.id);
        }
        return [];
      },
      { type, points, active },
    ).then((now) => {
      active = now;
    });
}
