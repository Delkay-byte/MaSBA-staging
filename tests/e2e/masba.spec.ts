import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createSyntheticWorkbook, SYNTHETIC_LEARNERS } from './workbook';

async function enterApp(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Continue on this device/i }).click();
}

async function importWorkbook(page: Page) {
  const workbook = createSyntheticWorkbook();
  await page
    .getByRole('link', { name: /Import workbook/i })
    .first()
    .click();
  await page.locator('input[type=file]').setInputFiles(workbook);
  await expect(page.getByText('Worksheets', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Import reviewed data/i }).click();
  await expect(page).toHaveURL(/#\/marks/);
  await expect(page.locator('.marks-grid tbody tr')).toHaveCount(SYNTHETIC_LEARNERS.length);
}

test('teacher imports a workbook, edits marks and reviews results', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);

  const firstCell = page.locator('.marks-grid tbody tr').first().locator('input').first();
  await firstCell.fill('12.5');
  await firstCell.press('Enter');
  await expect(page.locator('.badge').filter({ hasText: /Saved/ }).first()).toBeVisible();

  await page.goto('/#/results');
  await expect(page.getByRole('heading', { name: 'Results', exact: true })).toBeVisible();
  await expect(page.getByText('Consolidated class results')).toBeVisible();
  await expect(page.getByText(SYNTHETIC_LEARNERS[0], { exact: false }).first()).toBeVisible();

  await page.goto('/#/analytics');
  await expect(page.getByText('Class average')).toBeVisible();
  await expect(page.getByText('Subject comparison')).toBeVisible();

  await page.goto('/#/archives');
  await expect(page.getByText('All records by term')).toBeVisible();
  await expect(page.getByText('Download full backup')).toBeVisible();
});

test('invalid marks are rejected and keyboard navigation works', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);

  const row = page.locator('.marks-grid tbody tr').first();
  const firstCell = row.locator('input').first();
  await firstCell.fill('99');
  await firstCell.press('Enter');
  await expect(firstCell).toHaveClass(/invalid/);
  await expect(page.getByText(/Maximum is 20/).first()).toBeVisible();

  await firstCell.fill('10');
  await firstCell.press('Tab');
  await expect(row.locator('input').nth(1)).toBeFocused();
});

test('pasting a block of marks fills multiple cells', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);

  const firstCell = page.locator('.marks-grid tbody tr').first().locator('input').first();
  await firstCell.evaluate((element) => {
    const data = new DataTransfer();
    data.setData('text/plain', '1\t2\n3\t4');
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await expect(page.getByText(/4 mark\(s\) pasted/)).toBeVisible();
  const inputs = page.locator('.marks-grid tbody tr').first().locator('input');
  await expect(inputs.nth(0)).toHaveValue('1');
  await expect(inputs.nth(1)).toHaveValue('2');
});

test('full backup can be downloaded and restored', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/archives');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download full backup/i }).click();
  const download = await downloadPromise;
  const backupPath = await download.path();
  expect(backupPath).toBeTruthy();

  await page.locator('input[type=file]').setInputFiles(backupPath!);
  await expect(page.getByText('Review backup before restoring')).toBeVisible();
  await expect(page.getByText('Backup integrity checks passed')).toBeVisible();
  await page.getByRole('button', { name: /Restore this backup/i }).click();
  await expect(page.getByText(/Backup restored/).first()).toBeVisible();
});

test('primary pages pass an automated accessibility scan', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'The desktop journey seeds the workspace.');
  await page.goto('/');
  const welcome = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(
    welcome.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
  ).toEqual([]);

  await enterApp(page);
  await importWorkbook(page);
  for (const route of [
    '/#/',
    '/#/marks',
    '/#/results',
    '/#/analytics',
    '/#/intelligence',
    '/#/interventions',
    '/#/settings',
  ]) {
    await page.goto(route);
    const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(
      scan.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
      `${route}: ${scan.violations.map((v) => v.id).join(', ')}`,
    ).toEqual([]);
  }
});

test('reusing a roster in a new term keeps learners and clears marks', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop-only history journey.');
  await enterApp(page);
  await importWorkbook(page);

  await page.goto('/#/classes');
  await page.getByTitle('Reuse roster in a new term').first().click();
  await page.locator('.modal input').fill('Second Term');
  await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Saved' }).first()).toBeVisible();

  await page.goto('/#/marks');
  await expect(page.locator('.marks-grid tbody tr')).toHaveCount(SYNTHETIC_LEARNERS.length);
  const newTermValues = await page
    .locator('.marks-grid tbody input')
    .evaluateAll((elements) => elements.map((element) => (element as HTMLInputElement).value));
  expect(newTermValues.every((value) => value === '')).toBe(true);

  await page.goto('/#/archives');
  await expect(page.getByRole('button', { name: /Open/ })).toHaveCount(2);
  await page.getByRole('button', { name: /Open/ }).first().click();
  await page.goto('/#/marks');
  const oldTermValues = await page
    .locator('.marks-grid tbody input')
    .evaluateAll((elements) => elements.map((element) => (element as HTMLInputElement).value));
  expect(oldTermValues.some((value) => value !== '')).toBe(true);
});

test('a new workspace starts empty and is not seeded with reference learners', async ({ page }) => {
  await enterApp(page);
  await expect(page.getByText('No class yet')).toBeVisible();
  await expect(page.locator('.marks-grid')).toHaveCount(0);
  await page.goto('/#/classes');
  await expect(page.getByText('No academic year yet')).toBeVisible();
  await page.goto('/#/learners');
  await expect(page.getByText('No class selected')).toBeVisible();
});

test('teacher scope hides subjects she does not teach and blocks one-subject overall positions', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop-only subject-scope journey.');
  await enterApp(page);
  await importWorkbook(page);

  await page.goto('/#/classes');
  await page
    .getByRole('button', { name: /Manage subjects for/i })
    .first()
    .click();
  const maths = page.locator('.subject-row').filter({ hasText: 'MATHEMATICS' });
  await maths.getByRole('checkbox', { name: 'I teach this' }).uncheck();
  await maths.getByRole('checkbox', { name: 'Counts towards overall' }).uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();

  await page.goto('/#/marks');
  await expect(page.getByRole('tab', { name: /MATHEMATICS/ })).toHaveCount(0);
  await page.getByRole('tab', { name: /^All subjects/ }).click();
  await expect(page.getByRole('tab', { name: /MATHEMATICS/ })).toBeVisible();

  await page.goto('/#/results');
  await expect(page.getByText(/Overall class positions are unavailable/)).toBeVisible();
  await expect(page.getByText('Overall unavailable').first()).toBeVisible();
});

test('CSV export downloads an Excel-friendly file', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/archives');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export class results/i }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename().toLowerCase()).toMatch(/\.csv$/);
});

test('tablet layout has no horizontal overflow', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Runs once from the desktop project.');
  await page.setViewportSize({ width: 820, height: 1180 });
  await enterApp(page);
  await importWorkbook(page);
  for (const route of [
    '/#/',
    '/#/marks',
    '/#/results',
    '/#/analytics',
    '/#/intelligence',
    '/#/interventions',
    '/#/settings',
  ]) {
    await page.goto(route);
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `horizontal overflow on ${route}`).toBeLessThanOrEqual(1);
  }
});

test('installs the PWA shell and keeps marks editable while offline', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await expect(page.locator('.badge').filter({ hasText: /Saved/ }).first()).toBeVisible();

  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    if (!registration.active) throw new Error('No active service worker');
  });
  const manifest = await page.evaluate(() =>
    document.querySelector('link[rel=manifest]')?.getAttribute('href'),
  );
  expect(manifest).toBeTruthy();

  // One online reload lets the active service worker control this page.
  await page.reload();
  await expect(page.locator('.marks-grid tbody tr')).toHaveCount(SYNTHETIC_LEARNERS.length);

  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('.marks-grid tbody tr')).toHaveCount(SYNTHETIC_LEARNERS.length);
  await expect(page.getByText(/You are offline/)).toBeVisible();

  const firstCell = page.locator('.marks-grid tbody tr').first().locator('input').first();
  await firstCell.fill('7');
  await firstCell.press('Enter');
  await expect(page.locator('.badge').filter({ hasText: /Saved/ }).first()).toBeVisible();

  await page.context().setOffline(false);
});

test('device lock requires the PIN after a reload', async ({ page }) => {
  await enterApp(page);
  await page.goto('/#/settings');
  await page.getByLabel('New device PIN').fill('4821');
  await page.getByLabel('Confirm device PIN').fill('4821');
  await page.getByLabel('Lock timeout in minutes').fill('15');
  await page.getByRole('button', { name: /Enable lock/ }).click();
  await expect(page.getByText('Device lock enabled.')).toBeVisible();

  await page.reload();
  await expect(page.getByText('MaSBA is locked')).toBeVisible();
  await page.getByLabel('Device PIN').fill('1111');
  await page.getByRole('button', { name: /Unlock/ }).click();
  await expect(page.getByText('That PIN is not correct.')).toBeVisible();
  await page.getByLabel('Device PIN').fill('4821');
  await page.getByRole('button', { name: /Unlock/ }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test('intelligence views render from imported records', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/intelligence');
  await expect(page.getByRole('heading', { name: 'Intelligence' })).toBeVisible();
  await page.getByRole('tab', { name: 'Gender analysis' }).click();
  await expect(page.getByText('Boys vs girls')).toBeVisible();
  await page.getByRole('tab', { name: 'Learner performance' }).click();
  await expect(page.getByText('Learner performance profile')).toBeVisible();
  await page.getByRole('tab', { name: 'Assessment quality' }).click();
  await expect(page.getByText(/Question-level analysis is not available/)).toBeVisible();
});

test('no page overflows horizontally on this viewport', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  for (const route of [
    '/#/',
    '/#/marks',
    '/#/results',
    '/#/analytics',
    '/#/intelligence',
    '/#/interventions',
    '/#/settings',
  ]) {
    await page.goto(route);
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `horizontal overflow on ${route}`).toBeLessThanOrEqual(1);
  }
});
