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
  await expect(page.locator('#frames i[data-owner="selected"]')).toHaveCount(29);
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

test('the page is no longer than the screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await powerOn(page);
  await expect(page.locator('.packet').first()).toBeVisible();
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(height).toBe(900);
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

const screen = (page: Page) => page.locator('#screen');

test('what is saved survives a power cut, and the rest does not', async ({ page }) => {
  await powerOn(page);
  await run(page, 'edit a.txt');
  await expect(screen(page)).toContainText('New file');
  await page.keyboard.type('se queda, año');
  await page.keyboard.press('Control+s');
  await expect(screen(page)).toContainText('Saved');
  await expect(page.locator('#block-detail')).toContainText('/home/a.txt');
  await page.keyboard.type(' y esto no');
  await expect(screen(page)).toContainText('y esto no');
  await page.getByRole('button', { name: 'Cortar la corriente' }).click();
  await expect(page.locator('#power-note')).toContainText('Sin corriente');
  await page.getByRole('button', { name: 'Volver a encender' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-power', 'on');
  await expect(screen(page)).toContainText('Type help');
  await run(page, 'cat a.txt');
  await expect(page.locator('#screen-text')).toContainText('cat a.txt\nse queda, año/home $');
});

test('a power cut can be undone by going back', async ({ page }) => {
  await powerOn(page);
  await page.getByRole('button', { name: 'Cortar la corriente' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-power', 'cut');
  await page.getByRole('button', { name: 'Llamada anterior' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-power', 'on');
});

test('snake fills the terminal and gives it back', async ({ page }) => {
  await powerOn(page);
  await page.getByRole('button', { name: 'snake', exact: true }).click();
  await expect(page.locator('#screen-grid')).toContainText('score 0');
  await expect(page.locator('#screen-text')).toBeHidden();
  await expect(page.locator('#try')).toBeHidden();
  const fits = await page
    .locator('#screen')
    .evaluate(
      (box) => box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth,
    );
  expect(fits).toBe(true);
  // Contra la pared de arriba, para que acabe sin comer.
  await page.getByRole('button', { name: 'Arriba' }).click();
  await expect(page.locator('#screen-grid')).toContainText('game over', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Ctrl+X' }).click();
  await expect(page.locator('#screen-text')).toContainText('/home $ snake');
  await expect(page.locator('#keys')).toBeHidden();
});

test('the editor follows the size of the terminal', async ({ page }) => {
  await powerOn(page);
  await run(page, 'edit machine.txt');
  const bar = () =>
    page
      .locator('.screen-row')
      .evaluateAll((rows) => [
        rows.length,
        rows.findIndex((row) => row.textContent.includes('machine.txt')),
      ]);
  await expect.poll(async () => (await bar())[1]).toBeGreaterThan(0);
  const [before = 0] = await bar();
  await page.setViewportSize({ width: 1280, height: 1000 });
  await expect.poll(async () => (await bar())[0]).toBeGreaterThan(before);
  await expect
    .poll(async () => {
      const [rows = 0, place] = await bar();
      return place === rows - 2;
    })
    .toBe(true);
});

/** Otro ordenador en el mismo cable, abierto desde el primero. */
async function openAnother(page: Page): Promise<Page> {
  const [other] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('button', { name: 'Abrir otro ordenador' }).click(),
  ]);
  return other;
}

test('two windows talk to each other over the network', async ({ page }) => {
  await powerOn(page);
  await expect(page.locator('#address')).toHaveText('10.0.0.1');
  const other = await openAnother(page);
  // Se abre ya encendido.
  await expect(other.locator('#address')).toHaveText('10.0.0.2');

  await page.getByRole('button', { name: 'chat', exact: true }).click();
  await expect(page.locator('#network-status')).toHaveText('chat: espera en el puerto 4000');
  await expect(rows(page).nth(1).locator('.process-state')).toHaveText('espera a la red');
  await other.locator('#keyboard').focus();
  await run(other, 'chat 10.0.0.1');
  await expect(other.locator('#network-status')).toHaveText('chat: habla con 10.0.0.1:4000');
  await run(other, '¿estás ahí?');
  await expect(screen(page)).toContainText('10.0.0.2: ¿estás ahí?');
  await page.locator('#keyboard').focus();
  await run(page, 'sí');
  await expect(screen(other)).toContainText('10.0.0.1: sí');

  // Lo mismo, visto en los dos cables.
  const packet = (from: Page, isSent: boolean) =>
    from.locator(`.packet[data-sent="${String(isSent)}"]`, { hasText: '¿estás ahí?' });
  await expect(packet(other, true)).toBeVisible();
  await expect(packet(page, false)).toBeVisible();
  await expect(packet(page, false)).toHaveAttribute('title', /^10\.0\.0\.2:\d+ → 10\.0\.0\.1:4000/);

  // En pausa no contesta, y al seguir recibe lo que se le había mandado.
  await pause(page);
  await run(other, 'mientras no miras');
  await expect(screen(page)).not.toContainText('mientras no miras');
  await page.getByRole('button', { name: 'Seguir' }).click();
  await expect(screen(page)).toContainText('10.0.0.2: mientras no miras', { timeout: 15_000 });

  await other.keyboard.press('Control+c');
  await expect(screen(page)).toContainText('10.0.0.2 has left.');
});

const current = (page: Page) => page.locator('#code [aria-current="step"]');

/** Entera dentro de su lista, con un píxel de margen por el redondeo. */
const isLineSeen = (page: Page) =>
  current(page).evaluate((line) => {
    const box = line.parentElement?.getBoundingClientRect();
    const own = line.getBoundingClientRect();
    return box !== undefined && own.top >= box.top - 1 && own.bottom <= box.bottom + 1;
  });

test('a C program is compiled and followed line by line', async ({ page }) => {
  await powerOn(page);
  await run(page, 'cc hello.c');
  await expect(screen(page)).toContainText('Run it with ./hello');
  await expect(page.locator('#code-panel')).toBeHidden();
  await run(page, './hello');
  await expect(screen(page)).toContainText('5 squared is 25');
  // Ha acabado, pero su código sigue ahí para volver a verlo.
  await expect(page.locator('#code-note')).toHaveText('hello · ha terminado');
  await expect(page.locator('#network-panel')).toBeHidden();
  await page.getByRole('button', { name: 'Desde el principio' }).click();
  await expect(current(page)).toHaveText('int main(void) {');
  await expect(screen(page)).not.toContainText('Hello from C!');
  const next = page.getByRole('button', { name: 'Línea →' });
  await next.click();
  await expect(current(page)).toContainText('Hello from C!');
  await next.click();
  await expect(current(page)).toContainText('for (int i = 1');
  await expect(screen(page)).toContainText('Hello from C!');
  await next.click();
  await next.click();
  await expect(page.locator('#code-note')).toHaveText('hello · línea 3');
  await page.getByRole('button', { name: '← Línea' }).click();
  await expect(current(page)).toContainText('square(i)');

  await page.getByRole('button', { name: 'Seguir' }).click();
  await expect(page.locator('#code-note')).toHaveText('hello · ha terminado');
  await rows(page).nth(0).click();
  await expect(page.locator('#code-panel')).toBeHidden();
  await expect(page.locator('#network-panel')).toBeVisible();
});

test('the code follows the line that is running', async ({ page }) => {
  await powerOn(page);
  await page.getByRole('button', { name: 'life.c' }).click();
  await expect(screen(page)).toContainText('round 3');
  await expect(current(page)).toContainText('usleep');
  await expect(current(page)).toBeInViewport();
  // Está al final del fichero: la lista ha tenido que moverse.
  await expect.poll(() => isLineSeen(page)).toBe(true);
  await page.keyboard.press('Control+c');
  await expect(rows(page)).toHaveCount(1);
});

test('the line stays in view when its panel shrinks', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1300 });
  await powerOn(page);
  await page.getByRole('button', { name: 'life.c' }).click();
  await expect(current(page)).toContainText('usleep');
  await page.getByRole('button', { name: 'Pausa' }).click();
  await page.setViewportSize({ width: 1440, height: 760 });
  await expect.poll(() => isLineSeen(page)).toBe(true);
});

test('a mistake in C is pointed at', async ({ page }) => {
  await powerOn(page);
  await run(page, 'echo int main(void) { return x; } > a.c');
  await run(page, 'cc a.c');
  await expect(screen(page)).toContainText("cc: a.c:1:25: there is nothing called 'x'");
});

test('Tab completes names, and after Escape it leaves the terminal', async ({ page }) => {
  await powerOn(page);
  await page.keyboard.type('cat mach');
  await page.keyboard.press('Tab');
  await expect(screen(page)).toContainText('cat machine.txt');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(page.locator('#keyboard')).not.toBeFocused();
});

test('speaks English and remembers it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'EN: read this in English' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Turn on' })).toBeVisible();
  await expect(page).toHaveTitle('Vitrine, a computer from scratch');
});

for (const file of ['kernel.elf', 'disk.img']) {
  test(`says so when ${file} does not arrive, and can try again`, async ({ page }) => {
    await page.route(`**/${file}`, (route) => route.fulfill({ status: 404 }));
    await page.goto('/');
    await page.getByRole('button', { name: 'Encender' }).click();
    await expect(page.locator('#power-note')).toHaveText(`${file}: 404`);
    await page.unroute(`**/${file}`);
    await page.locator('#power').click();
    await expect(page.locator('#screen')).toContainText('Type help');
  });
}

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
    await page.getByRole('button', { name: 'Seguir' }).click();
    await expect(page.locator('#pause')).toHaveAttribute('data-paused', 'false');
    await page.getByRole('button', { name: 'life.c' }).click();
    await expect(current(page)).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press('Control+c');
    await expect(rows(page)).toHaveCount(1);
    await run(page, 'edit machine.txt');
    await expect(page.locator('#screen-grid')).toContainText('Ctrl+S save');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Cortar la corriente' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-power', 'cut');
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
    await page.getByRole('button', { name: 'Ctrl+C' }).tap();
    await page.getByRole('button', { name: 'life.c' }).tap();
    await expect(current(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});
