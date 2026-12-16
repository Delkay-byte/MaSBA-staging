import { expect, test, type Page } from '@playwright/test';
import { createSyntheticWorkbook, SYNTHETIC_LEARNERS } from './workbook';

/** The marks list is sorted by learner name, not by workbook row order. */
const SORTED_LEARNERS = [...SYNTHETIC_LEARNERS].sort();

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
  await expect(page.getByText('Worksheets', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Import reviewed data/i }).click();
  await expect(page).toHaveURL(/#\/marks/);
  await expect(page.locator('.student-list .student-row')).toHaveCount(SYNTHETIC_LEARNERS.length);
  // The workspace saves with a short debounce; wait until it is stored before
  // any reload or offline restart.
  await expect(page.locator('.badge').filter({ hasText: /Saved/ }).first()).toBeVisible();
}

async function waitForDraftValue(page: Page, value: string) {
  await expect
    .poll(() =>
      page.evaluate(async (expected) => {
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
            return (JSON.parse(row.payload) as { value?: string }).value === expected;
          } catch {
            return false;
          }
        });
      }, value),
    )
    .toBe(true);
}

test('mobile student entry shows learner, class, subject and position without horizontal scrolling', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Mobile-only student entry journey.');
  await enterApp(page);
  await importWorkbook(page);
  // Let the import notifications clear so the evidence screenshot shows the list.
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 12000 });

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: 'docs/release/evidence/mobile-marks-list.png', fullPage: false });

  await page.locator('.student-row').first().click();
  const dialog = page.getByTestId('student-entry-modal');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(SORTED_LEARNERS[0]!);
  await expect(dialog).toContainText('Student 1 of');
  await expect(page.getByTestId('student-position')).toHaveText(
    `Student 1 of ${SYNTHETIC_LEARNERS.length}`,
  );
  const inputs = dialog.locator('input');
  await expect(inputs.first()).toHaveAttribute('inputmode', 'decimal');
  const count = await inputs.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    await inputs.nth(index).fill('5');
  }
  await expect(page.getByTestId('student-total')).not.toContainText('Incomplete');
  const modalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(modalOverflow).toBeLessThanOrEqual(1);
  await dialog.locator('.student-sheet-body').evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.screenshot({
    path: 'docs/release/evidence/mobile-student-entry.png',
    fullPage: false,
  });

  await dialog.getByRole('button', { name: 'Save and Close' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.student-row').first()).toContainText('Complete');
});

test('mobile drafts survive closing, navigation, refresh and offline restart', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Mobile-only draft persistence journey.');
  await enterApp(page);
  await importWorkbook(page);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    if (!registration.active) throw new Error('No active service worker');
  });
  await page.reload();
  await expect(page.locator('.student-list .student-row')).toHaveCount(SYNTHETIC_LEARNERS.length);

  await page.locator('.student-row').first().click();
  const dialog = page.getByTestId('student-entry-modal');
  await dialog.locator('input').first().fill('12.');
  await dialog.locator('input').nth(1).fill('abc');
  await waitForDraftValue(page, '12.');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('draft-count')).toContainText('unfinished');
  await expect(page.getByTestId('resume-drafts')).toBeVisible();

  await page.getByTestId('resume-drafts').click();
  await expect(dialog.locator('input').first()).toHaveValue('12.');
  await expect(dialog.locator('input').nth(1)).toHaveValue('abc');
  await expect(dialog.getByText('Enter a number.').first()).toBeVisible();

  await page.goto('/#/results');
  await page.goto('/#/marks');
  await page.getByTestId('resume-drafts').click();
  await expect(dialog.locator('input').first()).toHaveValue('12.');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  await page.reload();
  await expect(page.locator('.student-list .student-row')).toHaveCount(SYNTHETIC_LEARNERS.length);
  await page.getByTestId('resume-drafts').click();
  await expect(dialog.locator('input').first()).toHaveValue('12.');

  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('.student-list .student-row')).toHaveCount(SYNTHETIC_LEARNERS.length);
  await page.getByTestId('resume-drafts').click();
  await expect(dialog.locator('input').first()).toHaveValue('12.');
  await expect(dialog.locator('input').nth(1)).toHaveValue('abc');
  await page.context().setOffline(false);
});

test('mobile Save All commits valid learners and keeps invalid entries for correction', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Mobile-only Save All journey.');
  await enterApp(page);
  await importWorkbook(page);
  const dialog = page.getByTestId('student-entry-modal');

  await page.locator('.student-row').first().click();
  await dialog.locator('input').first().fill('10');
  await waitForDraftValue(page, '10');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  await page.locator('.student-row').nth(1).click();
  await dialog.locator('input').first().fill('99');
  await waitForDraftValue(page, '99');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByTestId('save-all-marks').click();
  await expect(page.getByText(/valid mark\(s\) saved/i).first()).toBeVisible();

  // The invalid learner keeps the exact value and message.
  await page.locator('.student-row').nth(1).click();
  await expect(dialog.locator('input').first()).toHaveValue('99');
  await expect(dialog.getByText('Maximum is 20.').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  // The valid learner was committed and its draft cleared.
  await page.locator('.student-row').first().click();
  await expect(dialog.locator('input').first()).toHaveValue('10');
  await expect(dialog.getByText('Saved mark: 10').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  // Correcting the invalid learner commits it too.
  await page.locator('.student-row').nth(1).click();
  await dialog.locator('input').first().fill('9.5');
  await waitForDraftValue(page, '9.5');
  await dialog.getByRole('button', { name: 'Save and Close' }).click();
  await expect(dialog).toHaveCount(0);
  await page.locator('.student-row').nth(1).click();
  await expect(dialog.locator('input').first()).toHaveValue('9.5');
  await expect(dialog.getByText('Saved mark: 9.5').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByTestId('draft-count')).toHaveCount(0);
});

test('mobile blank stays blank and zero is saved as a real mark', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Mobile-only blank versus zero journey.');
  await enterApp(page);
  await importWorkbook(page);
  const dialog = page.getByTestId('student-entry-modal');
  await page.locator('.student-row').first().click();
  await dialog.locator('input').first().fill('0');
  // Clear an existing mark with real keystrokes; clearing must save blank, not zero.
  const secondInput = dialog.locator('input').nth(1);
  await secondInput.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await expect(secondInput).toHaveValue('');
  await waitForDraftValue(page, '0');
  await waitForDraftValue(page, '');
  await dialog.getByRole('button', { name: 'Save and Close' }).click();
  await expect(dialog).toHaveCount(0);

  await page.locator('.student-row').first().click();
  await expect(dialog.locator('input').first()).toHaveValue('0');
  await expect(dialog.getByText('Saved mark: 0').first()).toBeVisible();
  await expect(dialog.locator('input').nth(1)).toHaveValue('');
  await expect(dialog.getByText('Saved mark: blank (not zero)').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
});

test('mobile discard drafts requires explicit confirmation', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Mobile-only discard journey.');
  await enterApp(page);
  await importWorkbook(page);
  const dialog = page.getByTestId('student-entry-modal');
  await page.locator('.student-row').first().click();
  await dialog.locator('input').first().fill('7');
  await waitForDraftValue(page, '7');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByTestId('draft-count')).toBeVisible();

  page.once('dialog', (confirmation) => void confirmation.dismiss());
  await page.getByTestId('discard-drafts').click();
  await expect(page.getByTestId('draft-count')).toBeVisible();

  page.once('dialog', (confirmation) => void confirmation.accept());
  await page.getByTestId('discard-drafts').click();
  await expect(page.getByTestId('draft-count')).toHaveCount(0);
  await page.locator('.student-row').first().click();
  // Discarding drafts leaves the saved mark untouched (imported value 14).
  await expect(dialog.locator('input').first()).toHaveValue('14');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
});

test('mobile Save and Next moves forward and Previous Student moves back', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Mobile-only navigation journey.');
  await enterApp(page);
  await importWorkbook(page);
  const dialog = page.getByTestId('student-entry-modal');
  await page.locator('.student-row').first().click();
  await dialog.locator('input').first().fill('8');
  await dialog.getByRole('button', { name: 'Save and Next' }).click();
  await expect(page.getByTestId('student-position')).toHaveText(
    `Student 2 of ${SYNTHETIC_LEARNERS.length}`,
  );
  await expect(dialog).toContainText(SORTED_LEARNERS[1]!);
  await dialog.getByRole('button', { name: 'Previous Student' }).click();
  await expect(page.getByTestId('student-position')).toHaveText(
    `Student 1 of ${SYNTHETIC_LEARNERS.length}`,
  );
  await expect(dialog.locator('input').first()).toHaveValue('8');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
});
