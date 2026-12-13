import { expect, openTab, signIn, test, waitForStream } from './fixtures.js';

// Layout checks on each phone: nothing overflows sideways, the tab bar stays on
// screen, and tap targets are big enough for a thumb.
async function viewport(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  }));
}

test.describe('layout', () => {
  for (const tab of ['Screen', 'Trackpad', 'Controls']) {
    test(`${tab} fits the phone screen`, async ({ page, pc }) => {
      await signIn(page);
      await openTab(page, tab);
      if (tab === 'Screen') await waitForStream(page);

      const { scrollWidth, innerWidth, innerHeight } = await viewport(page);
      expect(scrollWidth, 'no horizontal scroll').toBeLessThanOrEqual(innerWidth);

      const nav = await page.getByRole('navigation').boundingBox();
      expect(nav.y + nav.height).toBeLessThanOrEqual(innerHeight + 1);
      expect(nav.y).toBeGreaterThan(innerHeight * 0.8);

      for (const name of ['Screen', 'Trackpad', 'Controls']) {
        const box = await page.getByRole('button', { name, exact: true }).boundingBox();
        expect(box.height, `${name} tab is tall enough to tap`).toBeGreaterThanOrEqual(40);
      }
    });
  }

  test('keyboard bar does not push the tab bar off screen', async ({ page, pc }) => {
    await signIn(page);
    await page.getByRole('button', { name: 'Keyboard' }).click();
    const { scrollWidth, innerWidth, innerHeight } = await viewport(page);
    const nav = await page.getByRole('navigation').boundingBox();
    expect(nav.y + nav.height).toBeLessThanOrEqual(innerHeight + 1);
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });

  test('landscape: the stream uses the wider screen', async ({ page, pc }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await signIn(page);
    await waitForStream(page);
    const canvas = await page.locator('canvas').boundingBox();
    expect(canvas.width).toBeGreaterThan(400);
    await page.screenshot({ path: `e2e/screenshots/${test.info().project.name}-landscape.png` });
  });
});
