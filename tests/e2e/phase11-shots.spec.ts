import { test, type Page } from '@playwright/test';
import { createSyntheticWorkbook } from './workbook';

const OUT = 'docs/release/screenshots-phase11';

async function enterApp(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Continue on this device/i }).click();
  const skip = page.getByRole('button', { name: 'Skip for now' });
  await skip.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

async function importWorkbook(page: Page) {
  await page.goto('/#/import');
  await page.locator('input[type=file]').setInputFiles(createSyntheticWorkbook());
  await page.getByRole('button', { name: /Import reviewed data/i }).click();
  await page.waitForURL(/#\/marks/);
}

test('capture mobile evidence with synthetic data', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto('/#/learners');
    await page.getByLabel('Sort learners').selectOption('name-za');
    await page.getByLabel('Filter by gender').selectOption('all');
    await page.screenshot({ path: `${OUT}/learners-${width}.png`, fullPage: false });

    await page.getByRole('button', { name: 'All Sections' }).click();
    await page.getByRole('dialog', { name: 'All Sections' }).waitFor();
    await page.screenshot({ path: `${OUT}/all-sections-${width}.png` });
    await page.keyboard.press('Escape');

    await page.goto('/#/help');
    await page
      .locator('.tutorial-row')
      .filter({ hasText: 'Read the analytics' })
      .getByRole('button', { name: 'Start' })
      .click();
    await page.locator('[data-tour="analytics-tabs"]').waitFor();
    await page.screenshot({ path: `${OUT}/tutorial-analytics-${width}.png` });
    await page.getByRole('button', { name: 'Skip tutorial' }).click();
  }
});
