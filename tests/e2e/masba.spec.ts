import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import {
  createLargeSyntheticWorkbook,
  createSyntheticWorkbook,
  SYNTHETIC_LEARNERS,
} from './workbook';

async function enterApp(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Continue on this device/i }).click();
  const skip = page.getByRole('button', { name: 'Skip for now' });
  await skip.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  if (await skip.isVisible().catch(() => false)) await skip.click();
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
  await expect(page.locator('.marks-grid tbody tr, .student-list .student-row')).toHaveCount(
    SYNTHETIC_LEARNERS.length,
  );
}

test('teacher imports a workbook, edits marks and reviews results', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name === 'mobile',
    'Desktop spreadsheet grid journey; mobile student entry has its own journey.',
  );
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

test('invalid marks are rejected and keyboard navigation works', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop spreadsheet keyboard journey.');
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

test('pasting a block of marks fills multiple cells', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop spreadsheet paste journey.');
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

  await page.getByLabel('Choose a MaSBA backup file').setInputFiles(backupPath!);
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

test('installs the PWA shell and keeps marks editable while offline', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === 'mobile',
    'Desktop spreadsheet offline journey; mobile has a dedicated offline draft test.',
  );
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

test('ten entered marks survive navigation away and back', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop spreadsheet journey.');
  await enterApp(page);
  await importWorkbook(page);
  const values = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  const cells = page.locator('.marks-grid tbody input');
  for (let index = 0; index < values.length; index += 1) {
    await cells.nth(index).fill(values[index]!);
    await cells.nth(index).press('Enter');
  }
  await page.goto('/#/results');
  await page.goto('/#/marks');
  for (let index = 0; index < values.length; index += 1) {
    await expect(cells.nth(index)).toHaveValue(values[index]!);
  }
  await expect(
    page
      .locator('.badge')
      .filter({ hasText: /Saved on device/ })
      .first(),
  ).toBeVisible();
});

test('a partially edited mark restores its exact raw value after refresh', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop spreadsheet journey.');
  await enterApp(page);
  await importWorkbook(page);
  await expect(page.locator('.badge').filter({ hasText: /Saved/ }).first()).toBeVisible();
  const firstCell = page.locator('.marks-grid tbody input').first();
  await firstCell.fill('abc');
  // The draft write is asynchronous; reload only once IndexedDB confirms it.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('masba-drafts');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const rows = await new Promise<{ payload: string }[]>((resolve, reject) => {
          const tx = db.transaction('cells', 'readonly');
          const request = tx.objectStore('cells').getAll();
          request.onsuccess = () => resolve(request.result as { payload: string }[]);
          request.onerror = () => reject(request.error);
        });
        db.close();
        return rows.some((row) => {
          try {
            return (JSON.parse(row.payload) as { value?: string }).value === 'abc';
          } catch {
            return false;
          }
        });
      }),
    )
    .toBe(true);
  await page.reload();
  await page.goto('/#/marks');
  await expect(page.locator('.marks-grid tbody input').first()).toHaveValue('abc');
  await expect(page.getByText(/uncommitted cell/).first()).toBeVisible();
});

test('marks entered offline survive an application restart', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop spreadsheet journey.');
  await enterApp(page);
  await importWorkbook(page);
  await expect(page.locator('.badge').filter({ hasText: /Saved/ }).first()).toBeVisible();
  await page.reload();
  await expect(page.locator('.marks-grid tbody tr')).toHaveCount(SYNTHETIC_LEARNERS.length);
  await page.context().setOffline(true);
  const cells = page.locator('.marks-grid tbody input');
  await cells.nth(0).fill('7');
  await cells.nth(0).press('Enter');
  await cells.nth(1).fill('8');
  await cells.nth(1).press('Enter');
  await expect(page.locator('.badge').filter({ hasText: /Saved/ }).first()).toBeVisible();
  await page.reload();
  await expect(cells.nth(0)).toHaveValue('7');
  await expect(cells.nth(1)).toHaveValue('8');
  await expect(page.getByText(/offline/i).first()).toBeVisible();
  await page.context().setOffline(false);
});

test('switching subjects does not lose uncommitted raw marks', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop spreadsheet journey.');
  await enterApp(page);
  await importWorkbook(page);
  await expect(page.locator('.badge').filter({ hasText: /Saved/ }).first()).toBeVisible();
  const tabs = page.locator('.tabs [role=tab]');
  test.skip((await tabs.count()) < 2, 'Workbook has only one subject.');
  const firstCell = page.locator('.marks-grid tbody input').first();
  await firstCell.fill('abc');
  await tabs.nth(1).click();
  await tabs.nth(0).click();
  await expect(page.locator('.marks-grid tbody input').first()).toHaveValue('abc');
});

test('advertised operations work while offline', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await expect(page.locator('.badge').filter({ hasText: /Saved/ }).first()).toBeVisible();
  await page.reload();
  await expect(page.locator('.marks-grid tbody tr, .student-list .student-row')).toHaveCount(
    SYNTHETIC_LEARNERS.length,
  );

  await page.context().setOffline(true);
  await page.goto('/#/learners');
  await page.getByRole('button', { name: /Add learner/i }).click();
  await page.getByLabel('Full name').fill('Offline Synthetic Learner');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Offline Synthetic Learner')).toBeVisible();

  await page.goto('/#/analytics');
  await expect(page.getByText('Class average')).toBeVisible();
  await page.goto('/#/intelligence');
  await page.getByRole('tab', { name: 'Gender analysis' }).click();
  await expect(page.getByText('Boys vs girls')).toBeVisible();

  await page.goto('/#/learners');
  const rosterDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export roster/i }).click();
  expect(await rosterDownload).toBeTruthy();

  await page.goto('/#/archives');
  const backupDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download full backup/i }).click();
  expect(await backupDownload).toBeTruthy();

  await expect(page.getByText(/offline/i).first()).toBeVisible();
  await page.context().setOffline(false);
});

test('result pages render a printable PDF from synthetic records', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Chromium PDF generation is desktop-only.');
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/results');
  await expect(page.getByText('Consolidated class results')).toBeVisible();
  const pdf = await page.pdf({ format: 'A4', printBackground: false });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.byteLength).toBeGreaterThan(2000);
});

test('large class results print without clipped content', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Chromium PDF generation is desktop-only.');
  await enterApp(page);
  const workbook = createLargeSyntheticWorkbook();
  await page
    .getByRole('link', { name: /Import workbook/i })
    .first()
    .click();
  await page.locator('input[type=file]').setInputFiles(workbook);
  await expect(page.getByText('Worksheets', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Import reviewed data/i }).click();
  await expect(page).toHaveURL(/#\/marks/);
  await page.goto('/#/results');
  await expect(page.getByText('Consolidated class results')).toBeVisible();
  const directory = path.join(process.cwd(), 'test-results', 'print');
  fs.mkdirSync(directory, { recursive: true });
  for (const [tab, file] of [
    ['Class results', 'class-results.pdf'],
    ['Learner results', 'learner-results.pdf'],
    ['Subject results', 'subject-results.pdf'],
    ['Finalization', 'finalization.pdf'],
  ] as const) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(150);
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: false,
      margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' },
    });
    fs.writeFileSync(path.join(directory, file), pdf);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  }
});

test('first-login tutorial can be started, advanced, skipped and reopened', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Continue on this device/i }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to MaSBA!' })).toBeVisible();
  await page.getByRole('button', { name: 'Start tutorial' }).click();
  await expect(page.getByText(/Step 1 of/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Welcome to MaSBA', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Next/ }).click();
  await expect(page.getByText(/Step 2 of/)).toBeVisible();
  await page.getByRole('button', { name: 'Close tutorial' }).click();
  await page.goto('/#/help');
  await expect(page.getByRole('heading', { name: 'Help and tutorials' })).toBeVisible();
  await page.getByRole('button', { name: 'Start full tour' }).click();
  await expect(page.getByText(/Step 1 of/)).toBeVisible();
  await page.getByRole('button', { name: 'Skip tutorial' }).click();
  await expect(page.getByText(/Step 1 of/)).toHaveCount(0);
});

test('responsive layouts have no horizontal overflow at the required widths', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === 'mobile',
    'Runs once on the desktop project with explicit widths.',
  );
  await enterApp(page);
  await importWorkbook(page);
  const routes = [
    '/#/',
    '/#/classes',
    '/#/learners',
    '/#/marks',
    '/#/results',
    '/#/analytics',
    '/#/intelligence',
    '/#/interventions',
    '/#/archives',
    '/#/settings',
    '/#/help',
  ];
  for (const width of [1440, 1280, 820, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of routes) {
      await page.goto(route);
      await page.waitForTimeout(180);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${route} at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
  // The collapsed rail must not introduce overflow either.
  if (await page.getByRole('button', { name: 'Collapse sidebar' }).isVisible()) {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    for (const width of [1440, 1280, 820]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/#/marks');
      await page.waitForTimeout(180);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `collapsed marks at ${width}px`).toBeLessThanOrEqual(1);
    }
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
  }
});

test('capture screenshots of the main pages for visual review', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop captures with explicit widths.');
  await enterApp(page);
  await importWorkbook(page);
  const directory = path.join(process.cwd(), 'test-results', 'screens');
  fs.mkdirSync(directory, { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [route, name] of [
      ['/#/', 'overview'],
      ['/#/marks', 'marks'],
      ['/#/results', 'results'],
      ['/#/analytics', 'analytics'],
      ['/#/settings', 'settings'],
      ['/#/help', 'help'],
    ] as const) {
      await page.goto(route);
      await page.waitForTimeout(220);
      await page.screenshot({
        path: path.join(directory, `${name}-${width}.png`),
        fullPage: false,
      });
    }
  }
});

test('notification bell and teacher messages page are reachable', async ({ page }) => {
  await enterApp(page);
  await expect(page.getByRole('button', { name: /Notifications/ })).toBeVisible();
  await page.goto('/#/messages');
  await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible();
  await page.goto('/#/help');
  await expect(page.getByRole('heading', { name: 'Help and tutorials' })).toBeVisible();
});

test('the sidebar collapses and remembers the choice', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'The sidebar toggle is desktop-only.');
  await enterApp(page);
  const shell = page.locator('.app-shell');
  await expect(shell).not.toHaveClass(/sidebar-collapsed/);
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(shell).toHaveClass(/sidebar-collapsed/);
  await expect(page.locator('.footer-full')).toBeHidden();
  await expect(page.locator('.footer-short')).toBeVisible();
  await page.reload();
  await expect(page.locator('.app-shell')).toHaveClass(/sidebar-collapsed/);
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.locator('.app-shell')).not.toHaveClass(/sidebar-collapsed/);
});
