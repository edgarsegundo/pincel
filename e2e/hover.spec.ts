import { expect, test, type Page } from '@playwright/test';
import { circle, rect, stroke, tri, types, wobblyRect, type P } from './helpers';

/** Mexe o mouse sem clicar e para (a pausa fecha o gesto). */
async function hover(page: Page, pts: P[], pauseMs = 700) {
  await page.mouse.move(pts[0]![0], pts[0]![1]);
  for (const [x, y] of pts.slice(1)) await page.mouse.move(x, y);
  await page.waitForTimeout(pauseMs);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); indexedDB.deleteDatabase('keyval-store'); });
  await page.reload();
  await page.waitForSelector('.toolbar');
});

const enable = (page: Page) => page.evaluate(() => (window as any).__pincel.settings.setState({ hoverDraw: true }));

test('flag desligada: mexer o mouse não desenha nada', async ({ page }) => {
  await hover(page, circle(400, 300, 90));
  expect(await types(page)).toEqual([]);
});

test('flag ligada: círculo, retângulo e triângulo viram forma só com movimento e pausa', async ({ page }) => {
  await enable(page);
  await hover(page, circle(300, 250, 80));
  await hover(page, rect(500, 200, 200, 130));
  await hover(page, tri(300, 420, 160, 140));
  expect(await types(page)).toEqual(['ellipse', 'rectangle', 'triangle']);
  await page.keyboard.press('Control+z'); // um único passo de histórico por forma
  expect(await types(page)).toEqual(['ellipse', 'rectangle']);
});

test('flag ligada: reta e movimento aberto não viram nada', async ({ page }) => {
  await enable(page);
  await hover(page, Array.from({ length: 40 }, (_, i) => [200 + i * 8, 300 + i * 2] as P));
  expect(await types(page)).toEqual([]);
});

test('flag ligada: traço ambíguo cai na IA (JEV)', async ({ page }) => {
  await enable(page);
  await page.evaluate(() => (window as any).__pincel.settings.setState({ hoverThreshold: 0.95 })); // o local não decide; a IA desempata
  const calls: unknown[] = [];
  await page.route('**/api/shape', (route) => {
    calls.push(1);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ shape: 'rectangle', confidence: 0.92, deliberate: 0.9, probabilities: { circle: 0.02, triangle: 0.02, rectangle: 0.92, diamond: 0.02, none: 0.02 }, model: 'jev-test' }) });
  });
  await hover(page, wobblyRect(300, 250, 220, 140));
  await expect.poll(() => types(page)).toEqual(['rectangle']);
  expect(calls).toHaveLength(1);
});

test('parâmetros: tamanho mínimo maior descarta a forma; o helptip aparece nas configurações', async ({ page }) => {
  await enable(page);
  await page.evaluate(() => (window as any).__pincel.settings.setState({ hoverMinSizePx: 200 }));
  await hover(page, circle(300, 250, 40)); // ~80 px < 200
  expect(await types(page)).toEqual([]);

  await page.evaluate(() => (window as any).__pincel.store.setState({ settingsOpen: true }));
  const tip = page.locator('.tip').first();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveAttribute('data-tip', /.+/);
});

test('clicar e arrastar um objeto logo após mexer o mouse não deixa o rastro do hover na tela', async ({ page }) => {
  await stroke(page, rect(300, 250, 200, 140));
  await page.mouse.click(300, 320); // seleciona a forma pela borda esquerda
  await enable(page);
  await page.mouse.move(600, 500);
  for (let i = 0; i < 12; i++) await page.mouse.move(600 + i * 10, 500 + i * 6); // rastro em andamento (sem pausar)
  await page.mouse.move(300, 320);
  await page.mouse.down();
  await page.mouse.move(340, 350, { steps: 5 });
  const live = await page.evaluate(() => { const l = (window as any).__pincel.live; return { active: l.active, n: l.points.length }; });
  expect(live).toEqual({ active: false, n: 0 });
  await page.mouse.up();
});

test('rastro do hover: pontilhado por padrão, nenhum quando configurado, e o desenho normal segue com tinta', async ({ page }) => {
  await enable(page);
  const trail = () => page.evaluate(() => (window as any).__pincel.live.trail);
  await page.mouse.move(300, 300);
  for (let i = 0; i < 6; i++) await page.mouse.move(300 + i * 15, 300 + i * 9);
  expect(await trail()).toBe('dotted');
  await page.waitForTimeout(700);
  await page.evaluate(() => (window as any).__pincel.settings.setState({ hoverTrail: 'hidden' }));
  for (let i = 0; i < 6; i++) await page.mouse.move(500 + i * 15, 300 + i * 9);
  expect(await trail()).toBe('hidden');
  await page.mouse.down();
  expect(await trail()).toBe('ink');
  await page.mouse.up();
});
