import { expect, test, type Page } from '@playwright/test';
import { SYNTHETIC_LEARNERS } from './workbook';
import { createClassWithRoster, importWorkbook as importMarksWorkbook } from './app';

async function enterApp(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Continue on this device/i }).click();
  const skip = page.getByRole('button', { name: 'Skip for now' });
  await skip.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

async function importWorkbook(page: Page) {
  await createClassWithRoster(page);
  await importMarksWorkbook(page);
  await expect(page).toHaveURL(/#\/marks/);
}

for (const width of [1440, 390, 360]) {
  test(`analytics tutorial crosses every page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await enterApp(page);
    await importWorkbook(page);
    await page.goto('/#/help');

    const row = page.locator('.tutorial-row').filter({ hasText: 'Read the analytics' });
    await row.getByRole('button', { name: 'Start' }).click();

    await expect(page).toHaveURL(/#\/analytics/);
    await expect(page.locator('[data-tour="analytics-tabs"]')).toBeVisible();
    await expect(page.locator('.tutorial-spotlight')).toBeVisible();

    await page.getByRole('button', { name: /Next/ }).click();
    await expect(page).toHaveURL(/#\/intelligence/);
    await expect(page.locator('[data-tour="intelligence-tabs"]')).toBeVisible();
    const card = await page.locator('.tutorial-card').boundingBox();
    const highlight = await page.locator('.tutorial-spotlight').boundingBox();
    if (card && highlight) {
      const overlaps =
        card.x < highlight.x + highlight.width &&
        card.x + card.width > highlight.x &&
        card.y < highlight.y + highlight.height &&
        card.y + card.height > highlight.y;
      expect(overlaps).toBe(false);
    }

    await page.getByRole('button', { name: /Next/ }).click();
    await expect(page).toHaveURL(/#\/interventions/);
    await expect(page.locator('[data-tour="interventions-register"]')).toBeVisible();

    await page.getByRole('button', { name: /Finish/ }).click();
    await expect(page.locator('.tutorial-card')).toHaveCount(0);

    await page.goto('/#/help');
    await expect(
      page.locator('.tutorial-row').filter({ hasText: 'Read the analytics' }),
    ).toContainText('Reviewed');
  });
}

test('tutorial controls survive Previous, Skip, Close and reopening', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/help');
  await page
    .locator('.tutorial-row')
    .filter({ hasText: 'A tour of MaSBA' })
    .getByRole('button', { name: 'Start' })
    .click();
  await expect(page.locator('.tutorial-card')).toBeVisible();
  await page.getByRole('button', { name: /Next/ }).click();
  await expect(page.locator('[data-tour="overview-kpis"]')).toBeVisible();
  await page.getByRole('button', { name: /Previous/ }).click();
  await expect(page.locator('.tutorial-progress')).toContainText('Step 1 of');
  await page.getByRole('button', { name: 'Skip tutorial' }).click();
  await expect(page.locator('.tutorial-card')).toHaveCount(0);
  await page.goto('/#/help');
  await page
    .locator('.tutorial-row')
    .filter({ hasText: 'A tour of MaSBA' })
    .getByRole('button', { name: /Start|Continue/ })
    .click();
  await page.getByRole('button', { name: 'Close tutorial' }).click();
  await expect(page.locator('.tutorial-card')).toHaveCount(0);
});

test('mobile All Sections menu exposes and opens every authorised route', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await enterApp(page);
  const toggle = page.getByRole('button', { name: 'All Sections' });
  await expect(toggle).toBeVisible();
  await toggle.click();
  const sheet = page.getByRole('dialog', { name: 'All Sections' });
  await expect(sheet).toBeVisible();

  const expected = [
    'Dashboard',
    'My class',
    'Learners',
    'My subjects',
    'Subject Teachers',
    'Marks Entry',
    'Import workbook',
    'Results',
    'Overall performance',
    'Analytics',
    'Intelligence',
    'Official reports',
    'Interventions',
    'Archives',
    'Messages',
    'Settings',
    'Help',
  ];
  for (const label of expected) {
    await expect(sheet.getByRole('link', { name: label, exact: true })).toBeVisible();
  }

  await sheet.getByRole('link', { name: 'Intelligence', exact: true }).click();
  await expect(page).toHaveURL(/#\/intelligence/);
  await expect(sheet).toHaveCount(0);
  await expect(toggle).toHaveClass(/active/);

  await toggle.click();
  await page
    .getByRole('dialog', { name: 'All Sections' })
    .getByRole('link', { name: 'Help', exact: true })
    .click();
  await expect(page).toHaveURL(/#\/help/);
  await expect(page.getByRole('heading', { name: 'Help and tutorials' })).toBeVisible();
});

test('no horizontal overflow at all supported widths', async ({ page }) => {
  await enterApp(page);
  for (const width of [320, 360, 390, 430, 768, 820, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const route of [
      '/',
      '/learners',
      '/marks',
      '/results',
      '/analytics',
      '/intelligence',
      '/settings',
      '/help',
    ]) {
      await page.goto(`/#${route}`);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${route} at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
});

test('a subject can be added after import without changing existing data', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop spreadsheet journey.');
  await enterApp(page);
  await importWorkbook(page);

  const marksBefore = await page
    .locator('.marks-grid tbody tr')
    .first()
    .locator('input')
    .first()
    .inputValue();
  await page.goto('/#/classes');
  await page.getByRole('button', { name: 'Add subject to Basic 5' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add subject' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Subject name').fill('Synthetic Science');
  await dialog.getByRole('button', { name: /^Add subject$/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page
      .locator('.toast')
      .filter({ hasText: /Subject added/ })
      .first(),
  ).toBeVisible();

  // Existing marks and learners are untouched.
  await page.goto('/#/learners');
  await expect(page.locator('.table tbody tr')).toHaveCount(SYNTHETIC_LEARNERS.length);
  await page.goto('/#/marks');
  const firstCell = page.locator('.marks-grid tbody tr').first().locator('input').first();
  expect(await firstCell.inputValue()).toBe(marksBefore);

  // The new subject exists with blank (not zero) marks for every learner.
  await page
    .getByRole('tab', { name: /Synthetic Science/ })
    .first()
    .click();
  const inputs = page.locator('.marks-grid tbody tr').first().locator('input');
  const count = await inputs.count();
  for (let index = 0; index < count; index += 1) {
    expect(await inputs.nth(index).inputValue()).toBe('');
  }

  // Entering a mark for the new subject keeps results and analytics working.
  await inputs.first().fill('10');
  await inputs.first().press('Enter');
  await page.goto('/#/results');
  await expect(page.getByText('Consolidated class results')).toBeVisible();
  await page.goto('/#/analytics');
  await expect(page.getByText('Class average')).toBeVisible();
  await page.goto('/#/intelligence');
  await expect(page.getByRole('heading', { name: 'Intelligence' })).toBeVisible();

  // A duplicate subject is refused with a clear message.
  await page.goto('/#/classes');
  await page.getByRole('button', { name: 'Add subject to Basic 5' }).click();
  const duplicateDialog = page.getByRole('dialog', { name: 'Add subject' });
  await duplicateDialog.getByLabel('Subject name').fill('synthetic science');
  await duplicateDialog.getByRole('button', { name: /^Add subject$/ }).click();
  await expect(duplicateDialog.getByText(/already exists in this class/i)).toBeVisible();
  await duplicateDialog.getByRole('button', { name: 'Cancel' }).click();
});

test('typing in a dialog keeps focus in the field', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/learners');
  await page.getByRole('button', { name: /Add learner/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Add learner' });
  const input = dialog.getByLabel('Full name');
  await input.pressSequentially('Synthetic New Learner', { delay: 15 });
  await expect(input).toHaveValue('Synthetic New Learner');
  await expect(input).toBeFocused();
  await dialog.getByRole('radio', { name: 'Girl' }).check();
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Synthetic New Learner')).toBeVisible();
  await expect(page.getByText('Girl', { exact: true }).first()).toBeVisible();
});

test('recovery export downloads and previews without changing data', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/archives');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Recovery export' }).click();
  const download = await downloadPromise;
  const filePath = await download.path();
  await page.getByLabel('Choose a MaSBA recovery export').setInputFiles(filePath!);
  const dialog = page.getByRole('dialog', { name: /Restore a private recovery export/ });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('pending operation(s)');
  await expect(dialog).toContainText('conflict record(s)');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Archives' })).toBeVisible();
});

test('install prompt follows the browser outcome', async ({ page }) => {
  await enterApp(page);
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    const state = window as unknown as { __install?: { promptCalls: number } };
    state.__install = { promptCalls: 0 };
    Object.assign(event, {
      prompt: async () => {
        state.__install!.promptCalls += 1;
      },
      userChoice: Promise.resolve({ outcome: 'accepted', platform: 'test' }),
    });
    window.dispatchEvent(event);
  });
  const dialog = page.getByRole('dialog', { name: 'Install MaSBA' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Install');
  await dialog.getByRole('button', { name: 'Install' }).click();
  await expect(dialog).toHaveCount(0);
  const promptCalls = await page.evaluate(
    () => (window as unknown as { __install: { promptCalls: number } }).__install.promptCalls,
  );
  expect(promptCalls).toBe(1);
});

test('learner sorting and gender filtering work together', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/learners');

  await page.getByRole('button', { name: `Edit ${SYNTHETIC_LEARNERS[0]}` }).click();
  await page.getByLabel('Gender', { exact: true }).selectOption('girl');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: `Edit ${SYNTHETIC_LEARNERS[1]}` }).click();
  await page.getByLabel('Gender', { exact: true }).selectOption('boy');
  await page.getByRole('button', { name: 'Save' }).click();

  await page.getByLabel('Sort learners').selectOption('name-za');
  const descending = await page.locator('.table tbody tr .name').allTextContents();
  expect(descending).toEqual([...descending].sort((a, b) => b.localeCompare(a)));
  await page.getByLabel('Sort learners').selectOption('name-az');
  const ascending = await page.locator('.table tbody tr .name').allTextContents();
  expect(ascending).toEqual([...ascending].sort((a, b) => a.localeCompare(b)));

  // Roster upload creates alternating genders; the two edits above move one
  // learner into each group, so the filters must reflect the stored values.
  await page.getByLabel('Filter by gender').selectOption('girl');
  await expect(page.locator('.table tbody tr')).toHaveCount(3);
  await expect(page.locator('.table tbody tr')).toContainText([SYNTHETIC_LEARNERS[0]!]);
  await expect(page.locator('.table tbody tr')).not.toContainText([SYNTHETIC_LEARNERS[1]!]);

  await page.getByLabel('Filter by gender').selectOption('boy');
  await expect(page.locator('.table tbody tr')).toHaveCount(3);
  await expect(page.locator('.table tbody tr')).toContainText([SYNTHETIC_LEARNERS[1]!]);
  await expect(page.locator('.table tbody tr')).not.toContainText([SYNTHETIC_LEARNERS[0]!]);

  await page.getByLabel('Filter by gender').selectOption('needs-correction');
  await expect(page.locator('.table tbody tr')).toHaveCount(0);
});
