import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import { enterApp, createClassWithRoster } from './app';
import { createSyntheticWorkbook } from './workbook';

const OUT = 'docs/release/screenshots-phase-a-fixes';

async function fillWizard(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Create class' });
  await dialog.getByLabel('New academic year name').fill('2026/2027');
  await dialog.getByLabel('New term name').fill('Term 1');
  await dialog.getByLabel('Class name').fill('Basic 5');
  await dialog.getByLabel('Class level').fill('Basic 5');
  await dialog.getByLabel('School name').fill('Synthetic Test School');
}

test('capture desktop Phase A fixes evidence with synthetic data', async ({ page }) => {
  fs.mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterApp(page);
  await page.goto('/#/classes');
  await page
    .getByRole('button', { name: /^Create class$/ })
    .first()
    .click();
  await fillWizard(page);
  await page.screenshot({ path: `${OUT}/after-create-class-1440.png` });
  const dialog = page.getByRole('dialog', { name: 'Create class' });
  await dialog.getByRole('button', { name: /^Create class$/ }).click();
  const setup = page.getByRole('dialog', { name: /Set up Basic 5/i });
  await expect(setup).toBeVisible();
  await page.screenshot({ path: `${OUT}/after-setup-progress-1440.png` });
  await setup.getByRole('button', { name: /Add students/ }).click();
  const add = page.getByRole('dialog', { name: 'Add learner' });
  await expect(add.getByTestId('generated-admission-preview')).toBeVisible();
  await page.screenshot({ path: `${OUT}/after-add-student-1440.png` });
  await add.getByRole('button', { name: 'Cancel' }).click();
  await setup.getByRole('button', { name: 'Finish setup' }).click();
  await page.goto('/#/');
  await expect(page.getByTestId('dashboard-shortcuts')).toBeVisible();
  await page.screenshot({ path: `${OUT}/after-dashboard-shortcuts-1440.png` });
  await page
    .getByTestId('dashboard-shortcuts')
    .getByRole('button', { name: /Add subject/ })
    .click();
  const subject = page.getByRole('dialog', { name: 'Add subject' });
  await subject.getByLabel('Subject name').fill('History');
  await page.screenshot({ path: `${OUT}/after-add-subject-1440.png` });
  await subject.getByRole('button', { name: 'Cancel' }).click();
});

test('capture import preview evidence with synthetic data', async ({ page }) => {
  fs.mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterApp(page);
  await createClassWithRoster(page);
  await page.goto('/#/import');
  await page.locator('input[type=file]').setInputFiles(createSyntheticWorkbook());
  await expect(page.getByText('Summary first', { exact: true })).toBeVisible();
  await page.screenshot({ path: `${OUT}/after-import-preview-1440.png`, fullPage: true });
});

test('capture mobile Phase A fixes evidence with synthetic data', async ({ page }) => {
  fs.mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await enterApp(page);
  await page.goto('/#/classes');
  await page
    .getByRole('button', { name: /^Create class$/ })
    .first()
    .click();
  await fillWizard(page);
  await page.screenshot({ path: `${OUT}/after-create-class-390.png` });
  const dialog = page.getByRole('dialog', { name: 'Create class' });
  await dialog.getByRole('button', { name: /^Create class$/ }).click();
  const setup = page.getByRole('dialog', { name: /Set up Basic 5/i });
  await expect(setup).toBeVisible();
  await setup.getByRole('button', { name: /Add students/ }).click();
  const add = page.getByRole('dialog', { name: 'Add learner' });
  await expect(add.getByTestId('generated-admission-preview')).toBeVisible();
  await page.screenshot({ path: `${OUT}/after-add-student-390.png` });
  await add.getByRole('button', { name: 'Cancel' }).click();
  await setup.getByRole('button', { name: 'Finish setup' }).click();
  await page.goto('/#/');
  await expect(page.getByTestId('dashboard-shortcuts')).toBeVisible();
  await page.screenshot({ path: `${OUT}/after-dashboard-shortcuts-390.png`, fullPage: true });
});
