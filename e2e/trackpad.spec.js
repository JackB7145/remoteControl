import { expect, openTab, pointIn, signIn, test, touch } from './fixtures.js';

const sum = (events, key) => events.reduce((total, e) => total + e[key], 0);

test.describe('trackpad tab', () => {
  test.beforeEach(async ({ page, pc }) => {
    await signIn(page);
    await openTab(page, 'Trackpad');
    await expect(page.getByTestId('trackpad-surface')).toBeVisible();
  });

  test('tap left-clicks without moving the cursor', async ({ page, pc }) => {
    const p = await pointIn(page.getByTestId('trackpad-surface'), 0.5, 0.5);
    await page.touchscreen.tap(p.x, p.y);
    await expect.poll(() => pc.events('mouse:button')).toEqual([expect.objectContaining({ button: 'left', action: 'click' })]);
    expect(await pc.events('mouse:move')).toEqual([]);
    await page.screenshot({ path: `e2e/screenshots/${test.info().project.name}-trackpad.png` });
  });

  test('Left and Right click buttons', async ({ page, pc }) => {
    await page.getByRole('button', { name: 'Left click' }).click();
    await page.getByRole('button', { name: 'Right click' }).click();
    await expect.poll(async () => (await pc.events('mouse:button')).map((e) => e.button)).toEqual(['left', 'right']);
  });

  test.describe('gestures', () => {
    test('one-finger drag moves the cursor relatively', async ({ page, pc }) => {
      const t = await touch(page);
      const pad = page.getByTestId('trackpad-surface');
      await t.drag(await pointIn(pad, 0.2, 0.5), await pointIn(pad, 0.8, 0.5));
      await expect.poll(async () => (await pc.events('mouse:move')).length).toBeGreaterThan(3);
      const moves = await pc.events('mouse:move');
      const fingerPx = (await pad.boundingBox()).width * 0.6;
      expect(sum(moves, 'dx')).toBeGreaterThan(fingerPx); // sensitivity 1.4 plus acceleration
      expect(Math.abs(sum(moves, 'dy'))).toBeLessThan(3);
      expect(await pc.events('mouse:button')).toEqual([]);
    });

    test('faster swipes travel further (acceleration)', async ({ page, pc }) => {
      const t = await touch(page);
      const pad = page.getByTestId('trackpad-surface');
      const a = await pointIn(pad, 0.3, 0.5);
      const b = await pointIn(pad, 0.7, 0.5);
      await t.drag(a, b, { steps: 40 });
      await page.waitForTimeout(150);
      const slow = sum(await pc.events('mouse:move'), 'dx');
      await t.drag(a, b, { steps: 4 });
      await page.waitForTimeout(150);
      const fast = sum(await pc.events('mouse:move'), 'dx') - slow;
      expect(fast).toBeGreaterThan(slow * 1.3);
    });

    test('two-finger tap right-clicks, three-finger tap middle-clicks', async ({ page, pc }) => {
      const t = await touch(page);
      const pad = page.getByTestId('trackpad-surface');
      await t.tap(await pointIn(pad, 0.4, 0.5), await pointIn(pad, 0.6, 0.5));
      await page.waitForTimeout(100);
      await t.tap(await pointIn(pad, 0.3, 0.5), await pointIn(pad, 0.5, 0.5), await pointIn(pad, 0.7, 0.5));
      await expect.poll(async () => (await pc.events('mouse:button')).map((e) => e.button)).toEqual(['right', 'middle']);
    });

    test('two-finger swipe scrolls without moving the cursor', async ({ page, pc }) => {
      const t = await touch(page);
      const pad = page.getByTestId('trackpad-surface');
      const from = [await pointIn(pad, 0.4, 0.3), await pointIn(pad, 0.6, 0.3)];
      const to = [await pointIn(pad, 0.4, 0.7), await pointIn(pad, 0.6, 0.7)];
      await t.down(...from);
      await t.glide(from, to);
      await t.up();
      await expect.poll(async () => (await pc.events('mouse:scroll')).length).toBeGreaterThan(0);
      expect(sum(await pc.events('mouse:scroll'), 'dy'), 'fingers down = scroll up = positive wheel').toBeGreaterThan(100);
      expect(await pc.events('mouse:move')).toEqual([]);
      expect(await pc.events('mouse:button')).toEqual([]);
    });

    test('hold then drag = click-and-drag; hold and release = right click', async ({ page, pc }) => {
      const t = await touch(page);
      const pad = page.getByTestId('trackpad-surface');
      const a = await pointIn(pad, 0.3, 0.5);
      const b = await pointIn(pad, 0.6, 0.5);
      await t.down(a);
      await t.sleep(650);
      await t.glide([a], [b]);
      await t.up();
      await expect.poll(async () => (await pc.events('mouse:button')).map((e) => e.action)).toEqual(['down', 'up']);
      const all = await pc.events();
      const during = all.slice(all.findIndex((e) => e.action === 'down')).filter((e) => e.type === 'mouse:move');
      expect(during.length).toBeGreaterThan(2);

      await t.down(a);
      await t.sleep(650);
      await t.up();
      await expect
        .poll(async () => (await pc.events('mouse:button')).map((e) => `${e.button}:${e.action}`))
        .toEqual(['left:down', 'left:up', 'right:click']);
    });

    test('trackpad speed setting scales movement', async ({ page, pc }) => {
      const t = await touch(page);
      const swipe = async () => {
        const pad = page.getByTestId('trackpad-surface');
        const before = sum(await pc.events('mouse:move'), 'dx');
        await t.drag(await pointIn(pad, 0.3, 0.5), await pointIn(pad, 0.6, 0.5), { steps: 20 });
        await page.waitForTimeout(150);
        return sum(await pc.events('mouse:move'), 'dx') - before;
      };
      const normal = await swipe();
      await openTab(page, 'Controls');
      await page.getByRole('slider', { name: 'Trackpad speed' }).fill('3');
      await openTab(page, 'Trackpad');
      const fast = await swipe();
      expect(fast / normal).toBeGreaterThan(1.8);
    });
  });
});
