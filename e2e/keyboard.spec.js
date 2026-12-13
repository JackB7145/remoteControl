import { expect, openTab, signIn, test } from './fixtures.js';

test.describe('keyboard', () => {
  test.beforeEach(async ({ page, pc }) => {
    await signIn(page);
  });

  test('typing, Enter, and the keyboard toggle', async ({ page, pc }) => {
    const toggle = page.getByRole('button', { name: 'Keyboard' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const box = page.getByPlaceholder('Type to send keystrokes…');
    await expect(box).toBeFocused();

    await box.pressSequentially('Hello there');
    await expect.poll(async () => (await pc.events('key:type')).map((e) => e.text).join('')).toBe('Hello there');
    await box.press('Enter');
    await expect.poll(async () => (await pc.events('key:press')).map((e) => e.key)).toEqual(['enter']);
    await expect(box).toHaveValue('');
    await page.screenshot({ path: `e2e/screenshots/${test.info().project.name}-keyboard.png` });

    await toggle.click();
    await expect(box).toBeHidden();
  });

  test('editing in the box mirrors on the PC', async ({ page, pc }) => {
    await page.getByRole('button', { name: 'Keyboard' }).click();
    const box = page.getByPlaceholder('Type to send keystrokes…');
    await box.pressSequentially('cat');
    await box.press('Backspace');
    await box.pressSequentially('r');
    await expect
      .poll(async () => (await pc.events()).map((e) => (e.type === 'key:type' ? e.text : `<${e.key}>`)).join(''))
      .toBe('cat<backspace>r');
  });

  test('shortcuts: Ctrl+C via the modifier toggle, Alt+Tab, arrows', async ({ page, pc }) => {
    await page.getByRole('button', { name: 'Keyboard' }).click();
    await page.getByRole('button', { name: 'Ctrl' }).click();
    const box = page.getByPlaceholder('ctrl + key…');
    await expect(box).toBeVisible();
    await box.pressSequentially('c');

    await page.getByRole('button', { name: 'Alt' }).click();
    await page.getByRole('button', { name: 'Tab' }).click();
    await page.getByRole('button', { name: 'Left' }).click();
    await page.getByRole('button', { name: 'Esc' }).click();

    await expect
      .poll(async () => (await pc.events('key:press')).map((e) => [...e.modifiers, e.key].join('+')))
      .toEqual(['ctrl+c', 'alt+tab', 'left', 'escape']);
    expect(await pc.events('key:type'), 'the shortcut letter is not typed').toEqual([]);
  });

  test('works from the trackpad tab and hides on Controls', async ({ page, pc }) => {
    await openTab(page, 'Trackpad');
    await page.getByRole('button', { name: 'Keyboard' }).click();
    await page.getByPlaceholder('Type to send keystrokes…').pressSequentially('ok');
    await expect.poll(async () => (await pc.events('key:type')).map((e) => e.text).join('')).toBe('ok');
    await openTab(page, 'Controls');
    await expect(page.getByPlaceholder('Type to send keystrokes…')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Keyboard' })).toHaveCount(0);
  });
});
