import { expect, openTab, PASSCODE, signIn, test } from './fixtures.js';

test.describe('controls tab', () => {
  test.beforeEach(async ({ page, pc }) => {
    await signIn(page);
    await openTab(page, 'Controls');
  });

  test('shows the PC state', async ({ page }) => {
    await expect(page.getByRole('slider', { name: 'Volume' })).toHaveValue('40');
    await expect(page.getByRole('slider', { name: 'Brightness' })).toHaveValue('70');
    await page.screenshot({ path: `e2e/screenshots/${test.info().project.name}-controls.png`, fullPage: true });
  });

  test('volume, mute and brightness', async ({ page, pc }) => {
    await page.getByRole('slider', { name: 'Volume' }).fill('72');
    await page.getByRole('button', { name: 'Mute' }).click();
    await expect(page.getByRole('button', { name: 'Muted' })).toBeVisible();
    await page.getByRole('slider', { name: 'Brightness' }).fill('25');

    await expect
      .poll(async () => (await pc.events()).map(({ at, ...e }) => e))
      .toEqual([
        { type: 'volume:set', level: 72 },
        { type: 'volume:mute', muted: true },
        { type: 'brightness:set', level: 25 },
      ]);
  });

  test('dragging the volume slider with a finger sends a smooth stream of levels', async ({ page, pc, browserName }) => {
    // Native range inputs only follow a finger through real touch input (Chromium DevTools).
    test.skip(browserName !== 'chromium', 'needs real touch input');
    const box = await page.getByRole('slider', { name: 'Volume' }).boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const at = (f) => [{ x: box.x + box.width * f, y: box.y + box.height / 2, id: 0 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.2) });
    for (let f = 0.25; f <= 0.95; f += 0.05) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(f) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await expect.poll(async () => (await pc.events('volume:set')).length).toBeGreaterThan(5);
    const levels = (await pc.events('volume:set')).map((e) => e.level);
    expect(levels.at(-1)).toBeGreaterThan(80);
    expect([...levels].sort((a, b) => a - b), 'rises steadily as the finger moves right').toEqual(levels);
  });

  test('media keys and shortcuts', async ({ page, pc }) => {
    for (const name of ['Previous', 'Play', 'Next', 'Show desktop', 'Switch app', 'Fullscreen', 'Close window']) {
      await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    }
    await expect
      .poll(async () => (await pc.events('key:press')).map((e) => [...e.modifiers, e.key].join('+')))
      .toEqual(['media_prev', 'media_playpause', 'media_next', 'win+d', 'alt+tab', 'f11', 'alt+f4']);
  });

  test('lock runs straight away', async ({ page, pc }) => {
    await page.getByRole('button', { name: 'Lock' }).click();
    await expect(page.getByText('Lock sent to your PC.')).toBeVisible();
    await expect.poll(() => pc.events('power')).toEqual([expect.objectContaining({ action: 'lock' })]);
  });

  test('shut down needs confirmation; cancel does nothing', async ({ page, pc }) => {
    await page.getByRole('button', { name: 'Shut down' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Shut down your PC?');
    await page.screenshot({ path: `e2e/screenshots/${test.info().project.name}-confirm.png` });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(200);
    expect(await pc.events('power')).toEqual([]);

    await page.getByRole('button', { name: 'Shut down' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Shut down' }).click();
    await expect(page.getByText('Shut down sent to your PC.')).toBeVisible();
    await expect.poll(() => pc.events('power')).toEqual([expect.objectContaining({ action: 'shutdown' })]);
  });

  test('restart and sleep also confirm', async ({ page, pc }) => {
    for (const label of ['Restart', 'Sleep']) {
      await page.getByRole('button', { name: label }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: label }).click();
      await expect(page.getByRole('alertdialog')).toBeHidden();
    }
    await expect.poll(async () => (await pc.events('power')).map((e) => e.action)).toEqual(['restart', 'sleep']);
  });

  test('a second phone sees volume changes live', async ({ page, browser }) => {
    const { baseURL, ...device } = test.info().project.use;
    const other = await browser.newContext({ ...device, baseURL });
    const phone2 = await other.newPage();
    try {
      await phone2.goto('/');
      await phone2.getByLabel('Passcode').fill(PASSCODE);
      await phone2.getByRole('button', { name: 'Connect' }).click();
      await phone2.getByRole('button', { name: 'Controls', exact: true }).click();
      await expect(phone2.getByRole('slider', { name: 'Volume' })).toHaveValue('40');

      await page.getByRole('slider', { name: 'Volume' }).fill('90');
      await expect(phone2.getByRole('slider', { name: 'Volume' })).toHaveValue('90');
    } finally {
      await other.close();
    }
  });

  test('sign out returns to the passcode screen', async ({ page }) => {
    await page.getByRole('button', { name: /Sign out/ }).click();
    await expect(page.getByLabel('Passcode')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Passcode')).toBeVisible();
  });
});
