import { expect, PASSCODE, test } from './fixtures.js';

test.describe('sign in', () => {
  test('wrong passcode is refused, right one connects', async ({ page, pc }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Universal Remote' })).toBeVisible();
    const connect = page.getByRole('button', { name: 'Connect' });
    await expect(connect).toBeDisabled();

    await page.getByLabel('Passcode').fill('not-it');
    await connect.click();
    await expect(page.getByRole('alert')).toHaveText('Wrong passcode');
    await page.screenshot({ path: `e2e/screenshots/${test.info().project.name}-login-error.png` });

    await page.getByLabel('Passcode').fill(PASSCODE);
    await connect.click();
    await expect(page.getByText('Connected')).toBeVisible();
    await expect(page.getByText('TEST-PC')).toBeVisible();
  });

  test('stays signed in after reopening the app', async ({ page, pc }) => {
    await page.goto('/');
    await page.getByLabel('Passcode').fill(PASSCODE);
    await page.getByLabel('Passcode').press('Enter');
    await expect(page.getByText('Connected')).toBeVisible();

    await page.reload();
    await expect(page.getByText('Connected')).toBeVisible();
    await expect(page.getByLabel('Passcode')).toHaveCount(0);
  });

  test('a stale token sends you back to sign in with a reason', async ({ page, pc }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('universal-remote.token', JSON.stringify('stale-token')));
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('passcode changed');
    await expect(page.getByLabel('Passcode')).toBeVisible();
  });

  test('is an installable app', async ({ page, request }) => {
    await page.goto('/');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    const manifest = await (await request.get(href)).json();
    expect(manifest).toMatchObject({ name: 'Universal Remote', display: 'standalone', start_url: '/' });
    for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
    expect((await request.get('/apple-touch-icon.png')).status()).toBe(200);
  });
});
