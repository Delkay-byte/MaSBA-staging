import { expect, test } from '@playwright/test';
import * as XLSX from 'xlsx';
import fs from 'node:fs';
import { enterApp, createClassWithRoster } from './app';

const COMPONENTS = [
  'Test 1 (/20)',
  'Group Work (/10)',
  'Test 2 (/10)',
  'Project Work (/10)',
  'Terminal Exam Raw Mark (/100)',
];

function workbookFile(
  sheets: { name: string; subject: string; rows: (string | number | null)[][] }[],
): string {
  const directory = `${process.cwd()}/test-results/fixtures`;
  fs.mkdirSync(directory, { recursive: true });
  const book = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const aoa: (string | number | null)[][] = [
      ['Synthetic preview workbook'],
      [],
      ['Subject', sheet.subject],
      ['Class', 'Basic 5'],
      ['Number of Rows', sheet.rows.length],
      ['Term', 'Term 1'],
      ['Teacher Name', 'Synthetic Teacher'],
      [],
      ['Student Name', 'Admission No', 'Gender', ...COMPONENTS],
      ...sheet.rows,
      ['SYNTHETIC QA DATA — these learners and marks are not real school records.'],
    ];
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(aoa), sheet.name);
  }
  const file = `${directory}/preview-safety.xlsx`;
  fs.writeFileSync(file, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
  return file;
}

test('class setup wizard, student form order and generated admission number', async ({ page }) => {
  await enterApp(page);
  await page.goto('/#/');
  await page
    .getByRole('button', { name: /^Create class$/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Create class' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Academic year', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Term', { exact: true })).toBeVisible();
  await dialog.getByLabel('New academic year name').fill('2026/2027');
  await dialog.getByLabel('New term name').fill('Term 1');
  await dialog.getByLabel('Class name').fill('Basic 5');
  await dialog.getByLabel('Class level').fill('Basic 5');
  await dialog.getByLabel('School name').fill('Synthetic Test School');
  await dialog.getByRole('button', { name: /^Create class$/ }).click();

  const setup = page.getByRole('dialog', { name: /Set up Basic 5/i });
  await expect(setup).toBeVisible();
  await expect(setup.getByTestId('setup-progress')).toContainText('Class created');
  await expect(setup.getByTestId('setup-progress')).toContainText('Learners added');
  await expect(setup.getByTestId('setup-progress')).toContainText('Subjects configured');
  await expect(setup.getByTestId('setup-progress')).toContainText('Teachers invited or assigned');

  await setup.getByRole('button', { name: /Add students/ }).click();
  const addDialog = page.getByRole('dialog', { name: 'Add learner' });
  await expect(addDialog).toBeVisible();
  const order = await addDialog.evaluate((node) => {
    const name = node.querySelector('input.input');
    const gender = node.querySelector('input[name="new-learner-gender"]');
    const admission = node.querySelector('[data-testid="admission-number-section"]');
    const add = Array.from(node.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Add',
    );
    const fields = [name, gender, admission, add];
    if (fields.some((field) => !field)) return null;
    return fields.every(
      (later, index) =>
        index === 0 ||
        Boolean(
          fields[index - 1]!.compareDocumentPosition(later!) & Node.DOCUMENT_POSITION_FOLLOWING,
        ),
    );
  });
  expect(order).toBe(true);

  const preview = addDialog.getByTestId('generated-admission-preview');
  await expect(preview).toBeVisible();
  const generatedNumber = (await preview.locator('strong').textContent())?.trim() ?? '';
  expect(generatedNumber).toMatch(/^STS-\d{8}-0001$/);
  await addDialog.getByLabel('Full name').pressSequentially('Synthetic Manual 01', { delay: 5 });
  await addDialog.getByRole('radio', { name: 'Girl', exact: true }).check();
  await addDialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(addDialog).toHaveCount(0);
  await expect(setup).toContainText('Synthetic Manual 01');

  // Manual admission numbers are trimmed, validated and never duplicate another learner.
  await setup.getByRole('button', { name: /Add students/ }).click();
  const duplicateDialog = page.getByRole('dialog', { name: 'Add learner' });
  await duplicateDialog.getByRole('radio', { name: 'Enter manually' }).check();
  await duplicateDialog.getByLabel('Full name').fill('Synthetic Manual 02');
  const manualInput = duplicateDialog
    .locator('[data-testid="admission-number-section"] input.input')
    .last();
  await manualInput.fill(`  ${generatedNumber.toLowerCase()}  `);
  await expect(duplicateDialog.getByText(/already used by Synthetic Manual 01/i)).toBeVisible();
  await duplicateDialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(duplicateDialog.getByRole('alert')).toContainText(/already used/i);
  await duplicateDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(duplicateDialog).toHaveCount(0);

  await setup.getByRole('button', { name: 'Finish setup' }).click();
  const dashboardShortcuts = page.getByTestId('dashboard-shortcuts');
  await expect(dashboardShortcuts).toBeVisible();
  for (const label of ['Add students', 'Add subject', 'Invite teachers', 'Upload student roster']) {
    await expect(dashboardShortcuts.getByRole('button', { name: new RegExp(label) })).toBeVisible();
  }
  await expect(dashboardShortcuts.getByRole('link', { name: /Upload SBA workbook/ })).toBeVisible();
  await page.goto('/#/learners');
  await expect(page.getByText('Synthetic Manual 01')).toBeVisible();
  await expect(page.getByText(generatedNumber).first()).toBeVisible();
});

test('dashboard add subject and invite shortcuts with duplicate and OWOP guards', async ({
  page,
}) => {
  await enterApp(page);
  await createClassWithRoster(page);
  await page.goto('/#/');
  const shortcuts = page.getByTestId('dashboard-shortcuts');
  await expect(shortcuts).toBeVisible();

  await shortcuts.getByRole('button', { name: /Add subject/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Add subject' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Subject name').fill('OWOP');
  await dialog.getByRole('button', { name: /^Add subject$/ }).click();
  await expect(dialog.getByRole('alert')).toContainText(/OWOP/i);
  await dialog.getByLabel('Subject name').fill('History');
  await dialog.getByLabel('Subject code').fill('HIS');
  await dialog.getByRole('button', { name: /^Add subject$/ }).click();
  await expect(dialog).toHaveCount(0);

  await shortcuts.getByRole('button', { name: /Add subject/ }).click();
  const duplicate = page.getByRole('dialog', { name: 'Add subject' });
  await duplicate.getByLabel('Subject name').fill('history');
  await duplicate.getByRole('button', { name: /^Add subject$/ }).click();
  await expect(duplicate.getByRole('alert')).toContainText(/already exists in this class/i);
  await duplicate.getByRole('button', { name: 'Cancel' }).click();

  await shortcuts.getByRole('button', { name: /Invite teachers/ }).click();
  const invite = page.getByRole('dialog', { name: 'Invite teachers' });
  await expect(invite).toBeVisible();
  await expect(invite).toContainText(/Sign in with Google to invite teachers/i);
  await expect(invite.getByRole('button', { name: /Send invitation/ })).toBeDisabled();
  await invite.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(invite).toHaveCount(0);
});

test('marks preview excludes summary rows, disables import until unmatched and invalid rows are resolved', async ({
  page,
}) => {
  await enterApp(page);
  await createClassWithRoster(page);
  const file = workbookFile([
    {
      name: 'ENGLISH',
      subject: 'ENGLISH LANGUAGE',
      rows: [
        ['AMA MENSAH', 'SYN-2026-001', 'Boy', 12.3, 5, 5, 5, 50],
        ['UNKNOWN LEARNER', '', 'Girl', 10, 5, 5, 5, 50],
        ['TOTAL', null, null, null, null, null, null, null],
      ],
    },
    {
      name: 'MATHS',
      subject: 'MATHEMATICS',
      rows: [['KOFI BOATENG', 'SYN-2026-002', 'Girl', 12.345, 5, 5, 5, 50]],
    },
  ]);
  await page.goto('/#/import');
  await expect(page.getByText(/Create a new class/i)).toHaveCount(0);
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByText('Summary first', { exact: true })).toBeVisible();
  await expect(page.getByText('3 summary/note row(s) excluded')).toBeVisible();
  await expect(page.getByText(/TOTAL/).first()).toBeVisible();
  await expect(page.getByText(/not a learner/i).first()).toBeVisible();
  const importButton = page.getByRole('button', { name: /Import reviewed marks/i });
  await expect(importButton).toBeDisabled();

  const correction = page
    .getByRole('table')
    .filter({ hasText: 'Supplied value' })
    .getByLabel('Correct KOFI BOATENG Test 1');
  await expect(correction).toHaveValue('12.345');
  await expect(page.getByRole('cell', { name: /0 to 20/ }).first()).toBeVisible();
  await correction.fill('12.3');
  await expect(page.getByText('Marks to correct')).toHaveCount(0);

  const assign = page.getByLabel(/Assign UNKNOWN LEARNER on ENGLISH row/);
  const efuaValue = await assign
    .locator('option')
    .filter({ hasText: 'EFUA ASANTE' })
    .getAttribute('value');
  expect(efuaValue).toBeTruthy();
  await assign.selectOption(efuaValue!);
  await expect(importButton).toBeEnabled();
  await importButton.click();
  await expect(page).toHaveURL(/#\/marks/);
  await expect(page.getByRole('tab', { name: /ENGLISH LANGUAGE/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /MATHEMATICS/ })).toBeVisible();
  await expect(page.locator('.marks-grid tbody tr, .student-list .student-row')).toHaveCount(6);
});

for (const width of [360, 390]) {
  test(`class setup and add learner fit at ${width}px without horizontal overflow`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 780 });
    await enterApp(page);
    await page.goto('/#/classes');
    await page
      .getByRole('button', { name: /^Create class$/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: 'Create class' });
    await expect(dialog).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await dialog.getByLabel('New academic year name').fill('2026/2027');
    await dialog.getByLabel('New term name').fill('Term 1');
    await dialog.getByLabel('Class name').fill('Basic 5');
    await dialog.getByLabel('Class level').fill('Basic 5');
    await dialog.getByLabel('School name').fill('Synthetic Test School');
    await dialog.getByRole('button', { name: /^Create class$/ }).click();
    const setup = page.getByRole('dialog', { name: /Set up Basic 5/i });
    await expect(setup).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await setup.getByRole('button', { name: /Add students/ }).click();
    const addDialog = page.getByRole('dialog', { name: 'Add learner' });
    await expect(addDialog).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await addDialog.getByRole('button', { name: 'Cancel' }).click();
    await setup.getByRole('button', { name: 'Finish setup' }).click();
  });
}
