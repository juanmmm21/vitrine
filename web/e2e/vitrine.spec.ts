import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'es-ES' });

async function powerOn(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Encender' }).click();
  await expect(page.locator('#screen')).toContainText('Type help');
  await expect(page.locator('#keyboard')).toBeFocused();
}

async function run(page: Page, command: string): Promise<void> {
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}

/** La pausa la confirma el worker: hasta entonces, lo que se lee es de un momento anterior. */
async function pause(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Pausa' }).click();
  await expect(page.locator('#pause')).toHaveAttribute('data-paused', 'true');
}

const rows = (page: Page) => page.locator('.process');

test('turns on, answers and turns off', async ({ page }) => {
  await powerOn(page);
  await run(page, 'cat machine.txt');
  await expect(page.locator('#screen')).toContainText('processor   RV64IMAC');
  await run(page, 'exit');
  await expect(page.locator('#power-note')).toHaveText('Apagado');
  await page.getByRole('button', { name: 'Volver a encender' }).click();
  await expect(page.locator('#screen')).not.toContainText('RV64IMAC');
  await expect(page.locator('#screen')).toContainText('Type help');
});

test('two programs share the processor in view', async ({ page }) => {
  await powerOn(page);
  await run(page, 'primes 3000000 &');
  await run(page, 'primes 3000000 &');
  await expect(rows(page)).toHaveCount(3);
  for (const row of [rows(page).nth(1), rows(page).nth(2)]) {
    await expect
      .poll(async () => ((await row.locator('path').getAttribute('d')) ?? '').split('M').length)
      .toBeGreaterThan(8);
  }
  // El más nuevo sale elegido; al elegir otro, la memoria que se enseña es la suya.
  await expect(rows(page).nth(2)).toHaveAttribute('aria-pressed', 'true');
  await rows(page).nth(0).click();
  await expect(rows(page).nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#frames i[data-owner="selected"]')).toHaveCount(12);
});

test('a program that breaks the rules leaves a mark', async ({ page }) => {
  await powerOn(page);
  await page.getByRole('button', { name: 'crash' }).click();
  await expect(page.locator('#screen')).toContainText('crash: killed');
  await expect(page.locator('.call[data-kind="fault"]')).toContainText('page fault 0x80000000');
});

test('goes back in time and forward again', async ({ page }) => {
  await powerOn(page);
  await run(page, 'ls');
  await expect(page.locator('#screen')).toContainText('welcome.txt');
  await pause(page);
  const slider = page.getByRole('slider', { name: 'Momento' });
  const now = Number(await slider.inputValue());
  await page.getByRole('button', { name: 'Una instrucción atrás' }).click();
  await expect(slider).toHaveValue(String(now - 1));
  await page.getByRole('button', { name: 'Una instrucción adelante' }).click();
  await expect(slider).toHaveValue(String(now));
  await slider.press('Home');
  await expect(page.locator('#screen')).not.toContainText('Vitrine');
  await slider.press('End');
  await expect(page.locator('#screen')).toContainText('welcome.txt');
  const calls = await page.locator('.call').count();
  await page.getByRole('button', { name: 'Llamada anterior' }).click();
  await page.getByRole('button', { name: 'Llamada anterior' }).click();
  await expect(page.locator('.call')).toHaveCount(calls - 1);
});

test('typing while paused says why nothing happens', async ({ page }) => {
  await powerOn(page);
  await pause(page);
  await page.locator('#screen').click();
  await page.keyboard.type('ls');
  await expect(page.locator('#hint')).toBeVisible();
  await page.getByRole('button', { name: 'Seguir' }).click();
  await expect(page.locator('#hint')).toBeHidden();
  await run(page, 'ls');
  await expect(page.locator('#screen')).toContainText('$ ls');
});

test('Ctrl+C ends the program in front', async ({ page }) => {
  await powerOn(page);
  await run(page, 'primes 9000000');
  await expect(rows(page)).toHaveCount(2);
  await page.keyboard.press('Control+c');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator('#screen')).toContainText('^C');
});

test('speaks English and remembers it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'EN: read this in English' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Turn on' })).toBeVisible();
  await expect(page).toHaveTitle('Vitrine, a computer from scratch');
});

test('says so when the kernel does not arrive', async ({ page }) => {
  await page.route('**/kernel.elf', (route) => route.fulfill({ status: 404 }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Encender' }).click();
  await expect(page.locator('#power-note')).toHaveText('kernel.elf: 404');
  await expect(page.locator('#power')).toBeEnabled();
});

for (const colorScheme of ['dark', 'light'] as const) {
  test(`has no accessibility problems in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto('/');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Encender' }).click();
    await page.getByRole('button', { name: 'crash' }).click();
    await expect(page.locator('.call[data-kind="fault"]')).toBeVisible();
    await pause(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('everything fits and works with the buttons', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Encender' }).tap();
    await page.getByRole('button', { name: 'primes &' }).tap();
    await expect(rows(page)).toHaveCount(2);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBe(390);
    const transport = await page.locator('.transport').boundingBox();
    expect(transport?.height).toBeLessThan(110);
  });
});
