import { test, type Page } from '@playwright/test';
import { createSyntheticWorkbook, SYNTHETIC_LEARNERS } from './workbook';

/**
 * Evidence images are written to a per-run folder, never straight into `docs/`.
 * A roster screenshot may only be committed after review: any name visible in
 * it is confidential personal data, and the import below is only synthetic by
 * default. Copy reviewed images into `docs/release/screenshots-phase11/` by hand.
 */
const OUT = process.env.MASBA_SHOTS_DIR ?? 'test-results/phase11-shots';

// The save badge shows a clock label; re-record the timestamps while capturing.
const PINNED_TIME = '2026-12-16T16:24:00.000Z';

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

/**
 * Returns the roster rows whose text does not belong to a synthetic learner
 * (for example a real name seeded into the device workspace).
 */
async function nonSyntheticRosterRows(page: Page): Promise<string[]> {
  const rows = page.locator('table tbody tr');
  const allowed = SYNTHETIC_LEARNERS.map((name) => name.toUpperCase());
  const offending: string[] = [];
  const count = await rows.count();
  for (let index = 0; index < count; index += 1) {
    const text = (await rows.nth(index).innerText()).toUpperCase();
    if (!text.includes('LEARNER_')) continue;
    if (allowed.some((name) => text.includes(name))) continue;
    offending.push(`row ${index + 1}`);
  }
  return offending;
}

async function pinClock(page: Page): Promise<void> {
  await page.evaluate((iso) => {
    const fixed = Date.parse(iso);
    const RealDate = Date;
    class PinnedDate extends RealDate {
      constructor() {
        super(fixed);
      }
      static now(): number {
        return fixed;
      }
    }
    (window as unknown as { Date: typeof Date }).Date = PinnedDate as unknown as typeof Date;
  }, PINNED_TIME);
}

test('capture mobile evidence with synthetic data', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/#/learners');
  await page.getByLabel('Filter by gender').selectOption('all');
  const offending = await nonSyntheticRosterRows(page);
  test.skip(
    offending.length > 0,
    `Roster contains non-synthetic learner names (${offending.join(', ')}); refusing to capture evidence screenshots.`,
  );
  await pinClock(page);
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
