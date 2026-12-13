import { expect, openTab, pointIn, signIn, test, touch, waitForStream } from './fixtures.js';

const near = (actual, expected, tolerance = 0.015) => Math.abs(actual - expected) <= tolerance;

test.describe('screen tab', () => {
  test.beforeEach(async ({ page, pc }) => {
    await signIn(page);
    await waitForStream(page);
  });

  test('streams the PC screen, letterboxed and live', async ({ page, pc }) => {
    // Sample the drawn frame: the fixture has a gold square in its top-left corner.
    const corner = await page.locator('canvas').evaluate((c) => [...c.getContext('2d').getImageData(20, 20, 1, 1).data]);
    expect(corner[0]).toBeGreaterThan(200);
    expect(corner[1]).toBeGreaterThan(170);
    expect(corner[2]).toBeLessThan(80);

    const canvas = await page.locator('canvas').boundingBox();
    expect(canvas.width / canvas.height).toBeCloseTo(1280 / 720, 1);

    const first = (await pc.frames()).frames;
    await expect.poll(async () => (await pc.frames()).frames).toBeGreaterThan(first + 3);
    await expect(page.getByText(/fps · \d+ ms/)).toBeVisible();
    await page.screenshot({ path: `e2e/screenshots/${test.info().project.name}-screen.png` });
  });

  test('tap clicks exactly where you tapped', async ({ page, pc }) => {
    const p = await pointIn(page.locator('canvas'), 0.25, 0.4);
    await page.touchscreen.tap(p.x, p.y);

    await expect.poll(() => pc.events('mouse:button')).toEqual([expect.objectContaining({ button: 'left', action: 'click' })]);
    const [moveTo] = await pc.events('mouse:moveTo');
    expect(near(moveTo.x, 0.25) && near(moveTo.y, 0.4), JSON.stringify(moveTo)).toBe(true);
  });

  test('double tap lands both clicks on the same pixel (a real double-click)', async ({ page, pc }) => {
    const a = await pointIn(page.locator('canvas'), 0.5, 0.5);
    await page.touchscreen.tap(a.x, a.y);
    await page.touchscreen.tap(a.x + 5, a.y + 4); // fingers never land twice in the same spot

    await expect.poll(async () => (await pc.events('mouse:button')).length).toBe(2);
    const moves = await pc.events('mouse:moveTo');
    expect(moves.at(-1).x).toBe(moves[0].x);
    expect(moves.at(-1).y).toBe(moves[0].y);
  });

  test('the cursor overlay follows your taps', async ({ page, pc }) => {
    const p = await pointIn(page.locator('canvas'), 0.7, 0.3);
    await page.touchscreen.tap(p.x, p.y);
    const cursor = page.getByTestId('remote-cursor');
    await expect(cursor).toBeVisible();
    await expect
      .poll(async () => {
        const box = await cursor.boundingBox();
        return Math.hypot(box.x - p.x, box.y - p.y);
      })
      .toBeLessThan(6);
  });

  test.describe('gestures', () => {
    test('dragging moves the cursor without clicking (hover)', async ({ page, pc }) => {
      const t = await touch(page);
      const canvas = page.locator('canvas');
      await t.drag(await pointIn(canvas, 0.2, 0.5), await pointIn(canvas, 0.6, 0.5));

      await expect.poll(async () => (await pc.events('mouse:moveTo')).length).toBeGreaterThan(3);
      const moves = await pc.events('mouse:moveTo');
      expect(near(moves.at(-1).x, 0.6, 0.02)).toBe(true);
      expect(await pc.events('mouse:button')).toEqual([]);
    });

    test('press and hold right-clicks', async ({ page, pc }) => {
      const t = await touch(page);
      await t.down(await pointIn(page.locator('canvas'), 0.5, 0.5));
      await t.sleep(650);
      await t.up();
      await expect.poll(() => pc.events('mouse:button')).toEqual([expect.objectContaining({ button: 'right', action: 'click' })]);
    });

    test('hold then drag performs a click-and-drag', async ({ page, pc }) => {
      const t = await touch(page);
      const canvas = page.locator('canvas');
      const from = await pointIn(canvas, 0.3, 0.3);
      const to = await pointIn(canvas, 0.6, 0.6);
      await t.down(from);
      await t.sleep(650);
      await t.glide([from], [to]);
      await t.up();

      await expect.poll(async () => (await pc.events('mouse:button')).map((e) => e.action)).toEqual(['down', 'up']);
      const all = await pc.events();
      const downAt = all.findIndex((e) => e.action === 'down');
      const upAt = all.findIndex((e) => e.action === 'up');
      const pressedAt = all.slice(0, downAt).filter((e) => e.type === 'mouse:moveTo').at(-1);
      expect(near(pressedAt.x, 0.3) && near(pressedAt.y, 0.3), 'pressed at the start point').toBe(true);
      const during = all.slice(downAt, upAt).filter((e) => e.type === 'mouse:moveTo');
      expect(during.length).toBeGreaterThan(2);
      expect(near(during.at(-1).x, 0.6, 0.02)).toBe(true);
    });

    test('two-finger tap right-clicks', async ({ page, pc }) => {
      const t = await touch(page);
      const canvas = page.locator('canvas');
      await t.tap(await pointIn(canvas, 0.4, 0.5), await pointIn(canvas, 0.6, 0.5));
      await expect.poll(() => pc.events('mouse:button')).toEqual([expect.objectContaining({ button: 'right', action: 'click' })]);
    });

    test('two-finger swipe scrolls (natural direction)', async ({ page, pc }) => {
      const t = await touch(page);
      const canvas = page.locator('canvas');
      const from = [await pointIn(canvas, 0.4, 0.8), await pointIn(canvas, 0.6, 0.8)];
      const to = [await pointIn(canvas, 0.4, 0.2), await pointIn(canvas, 0.6, 0.2)];
      await t.down(...from);
      await t.glide(from, to);
      await t.up();

      await expect.poll(async () => (await pc.events('mouse:scroll')).length).toBeGreaterThan(0);
      const total = (await pc.events('mouse:scroll')).reduce((sum, e) => sum + e.dy, 0);
      expect(total, 'fingers up = content up = scroll down = negative wheel').toBeLessThan(-100);
      await expect(page.getByRole('button', { name: 'Fit' })).toHaveCount(0);
    });

    test('pinch zooms in, taps still map correctly, and Fit resets', async ({ page, pc }) => {
      const t = await touch(page);
      const canvas = page.locator('canvas');
      const before = await canvas.boundingBox();
      const c = await pointIn(canvas, 0.5, 0.5);
      const start = [{ x: c.x - 30, y: c.y }, { x: c.x + 30, y: c.y }];
      const end = [{ x: c.x - 120, y: c.y }, { x: c.x + 120, y: c.y }];
      await t.down(...start);
      await t.glide(start, end);
      await t.up();

      const fit = page.getByRole('button', { name: 'Fit' });
      await expect(fit).toBeVisible();
      const zoomed = await canvas.boundingBox();
      expect(zoomed.width / before.width).toBeGreaterThan(2.5);
      expect(await pc.events('mouse:button'), 'zooming never clicks').toEqual([]);

      // Tap while zoomed: should hit the matching spot on the PC.
      const target = await pointIn(canvas, 0.55, 0.45);
      await page.touchscreen.tap(target.x, target.y);
      await expect.poll(async () => (await pc.events('mouse:button')).length).toBe(1);
      const moveTo = (await pc.events('mouse:moveTo')).at(-1);
      expect(near(moveTo.x, 0.55, 0.01) && near(moveTo.y, 0.45, 0.01), JSON.stringify(moveTo)).toBe(true);
      await page.screenshot({ path: `e2e/screenshots/${test.info().project.name}-screen-zoomed.png` });

      await fit.click();
      await expect(fit).toBeHidden();
      const reset = await canvas.boundingBox();
      expect(reset.width).toBeCloseTo(before.width, 0);
    });
  });

  test('tells you when the screen cannot be captured, then recovers', async ({ page, pc }) => {
    await pc.setScreen('unavailable');
    await expect(page.getByText(/can.t be captured right now/)).toBeVisible();
    await page.screenshot({ path: `e2e/screenshots/${test.info().project.name}-screen-unavailable.png` });
    await pc.setScreen('ok');
    await expect(page.getByText(/can.t be captured right now/)).toBeHidden({ timeout: 8000 });
  });

  test('a capture error shows a retry state, then recovers', async ({ page, pc }) => {
    await pc.setScreen('error');
    await expect(page.getByText('Lost the stream. Retrying…')).toBeVisible();
    await pc.setScreen('ok');
    await expect(page.getByText('Lost the stream. Retrying…')).toBeHidden({ timeout: 8000 });
  });

  test('stream pauses on other tabs and resumes on return', async ({ page, pc }) => {
    await openTab(page, 'Controls');
    await page.waitForTimeout(400);
    const paused = (await pc.frames()).frames;
    await page.waitForTimeout(1000);
    expect((await pc.frames()).frames - paused).toBeLessThanOrEqual(1);

    await openTab(page, 'Screen');
    await expect.poll(async () => (await pc.frames()).frames).toBeGreaterThan(paused + 2);
  });

  test('screen quality setting changes what is requested and persists', async ({ page, pc }) => {
    await expect.poll(async () => (await pc.frames()).lastRequest).toEqual({ maxWidth: 1280, quality: 55 });
    await openTab(page, 'Controls');
    await page.getByRole('button', { name: 'Low' }).click();
    await openTab(page, 'Screen');
    await expect.poll(async () => (await pc.frames()).lastRequest).toEqual({ maxWidth: 960, quality: 40 });

    await page.reload();
    await waitForStream(page);
    await expect.poll(async () => (await pc.frames()).lastRequest).toEqual({ maxWidth: 960, quality: 40 });
  });
});
