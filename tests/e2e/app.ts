import { expect, type Page } from '@playwright/test';
import {
  createSyntheticRosterWorkbook,
  createSyntheticWorkbook,
  SYNTHETIC_LEARNERS,
} from './workbook';

export async function enterApp(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Continue on this device/i }).click();
  const skip = page.getByRole('button', { name: 'Skip for now' });
  await skip.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

/**
 * Creates a class through the single class-setup popup and adds its learners
 * through the separate roster workbook upload (or the manual Add learner form).
 */
export async function createClassWithRoster(
  page: Page,
  options: {
    names?: string[];
    className?: string;
    level?: string;
    manual?: boolean;
  } = {},
) {
  const names = options.names ?? SYNTHETIC_LEARNERS;
  const className = options.className ?? 'Basic 5';
  const level = options.level ?? className;
  await page.goto('/#/classes');
  await page
    .getByRole('button', { name: /^Create class$/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Create class' });
  await expect(dialog).toBeVisible();
  if (await dialog.getByLabel('New academic year name').isVisible()) {
    await dialog.getByLabel('New academic year name').fill('2026/2027');
  }
  if (await dialog.getByLabel('New term name').isVisible()) {
    await dialog.getByLabel('New term name').fill('Term 1');
  }
  await dialog.getByLabel('Class name').fill(className);
  await dialog.getByLabel('Class level').fill(level);
  await dialog.getByLabel('School name').fill('Synthetic Test School');
  await dialog.getByRole('button', { name: /^Create class$/ }).click();
  const setup = page.getByRole('dialog', { name: `Set up ${className}` });
  await expect(setup).toBeVisible();
  await expect(setup.getByTestId('setup-progress')).toContainText('Class created');

  if (options.manual) {
    for (const [index, name] of names.entries()) {
      await setup.getByRole('button', { name: /Add students/ }).click();
      const addDialog = page.getByRole('dialog', { name: 'Add learner' });
      await addDialog.getByLabel('Full name').fill(name);
      await addDialog
        .getByRole('radio', { name: index % 2 === 0 ? 'Boy' : 'Girl', exact: true })
        .check();
      await addDialog.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(addDialog).toHaveCount(0);
      await expect(setup.getByTestId('setup-progress')).toContainText(`${index + 1}`);
    }
  } else {
    await setup.getByRole('button', { name: /Upload student roster workbook/ }).click();
    const rosterDialog = page.getByRole('dialog', { name: 'Upload student roster' });
    await expect(rosterDialog).toBeVisible();
    await rosterDialog
      .locator('input[type=file]')
      .setInputFiles(createSyntheticRosterWorkbook(names));
    const addButton = rosterDialog.getByRole('button', { name: /Add \d+ learner\(s\)/ });
    await expect(addButton).toBeEnabled();
    await addButton.click();
    await expect(rosterDialog).toHaveCount(0);
    await expect(setup.getByTestId('setup-progress')).toContainText(String(names.length));
  }
  await setup.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page.getByRole('dialog', { name: /Set up/ })).toHaveCount(0);
}

export async function importWorkbook(page: Page) {
  const workbook = createSyntheticWorkbook();
  await page.goto('/#/import');
  await page.locator('input[type=file]').setInputFiles(workbook);
  await expect(page.getByText('Summary first', { exact: true })).toBeVisible();
  const importButton = page.getByRole('button', { name: /Import reviewed marks/i });
  await expect(importButton).toBeEnabled();
  await importButton.click();
  await expect(page).toHaveURL(/#\/marks/);
}

/** Seeds a class, its roster and a marks import, then leaves the app on Marks. */
export async function seedImportedClass(page: Page) {
  await createClassWithRoster(page);
  await importWorkbook(page);
  await expect(page.locator('.marks-grid tbody tr, .student-list .student-row')).toHaveCount(
    SYNTHETIC_LEARNERS.length,
  );
}
