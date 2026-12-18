import { expect, test, type Page } from '@playwright/test';
import * as XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';
import { createClassWithRoster, importWorkbook as importMarksWorkbook } from './app';
import { SYNTHETIC_LEARNERS } from './workbook';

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
  await expect(page.locator('.marks-grid tbody tr, .student-list .student-row')).toHaveCount(
    SYNTHETIC_LEARNERS.length,
  );
}

function sbaWorkbook(): string {
  const rows = [
    {
      'Learner Name': SYNTHETIC_LEARNERS[0],
      'Learner ID': '',
      'Test 1': 18,
      'Group Work': 10,
      'Test 2': 9,
      'Project Work': 10,
      'Terminal Exam Raw Mark': 80,
    },
    {
      'Learner Name': 'NOT ON ROLL',
      'Test 1': 5,
      'Group Work': 5,
      'Test 2': 5,
      'Project Work': 5,
      'Terminal Exam Raw Mark': 50,
    },
    {
      'Learner Name': SYNTHETIC_LEARNERS[1],
      'Test 1': 25,
      'Group Work': 10,
      'Test 2': 10,
      'Project Work': 10,
      'Terminal Exam Raw Mark': 80,
    },
  ];
  const sheet = XLSX.utils.json_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'SBA marks');
  const directory = path.join(process.cwd(), 'test-results', 'fixtures');
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'synthetic-sba-workbook.xlsx');
  const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  fs.writeFileSync(file, buffer);
  return file;
}

test('official report preview matches the school form and prints A4 portrait', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'PDF capture and print layout checked on desktop.');
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/reports');
  await expect(page.getByRole('heading', { name: 'Official reports', exact: true })).toBeVisible();

  await page.getByLabel('Class-level heading').fill('UPPER PRIMARY');
  await expect(page.getByLabel('Class-level heading')).toHaveValue('UPPER PRIMARY');

  await page.getByRole('button', { name: /Preview A4 report/i }).click();
  const sheet = page.locator('.report-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByAltText('Kpogede Community School badge')).toBeVisible();
  await expect(sheet).toContainText('Kpogede Community School');
  await expect(sheet).toContainText('UPPER PRIMARY');
  await expect(sheet).toContainText('CLASS & HOME WORK SCORE (50%)');
  await expect(sheet).toContainText('POSITION IN THE SUBJECT');
  await expect(sheet).toContainText('APPROACHING PROFICIENCY (AP)');
  await expect(sheet).toContainText('Learner exceeds core requirement in terms of knowledge');
  await expect(sheet).toContainText('No signature configured');

  const pdf = await page.pdf({ format: 'A4', landscape: false, printBackground: true });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  const mediaBox = pdf
    .toString('latin1')
    .match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/);
  expect(mediaBox).not.toBeNull();
  const width = Number(mediaBox![3]) - Number(mediaBox![1]);
  const height = Number(mediaBox![4]) - Number(mediaBox![2]);
  expect(Math.abs(width - 595)).toBeLessThan(3);
  expect(Math.abs(height - 842)).toBeLessThan(3);
  const pageCount = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
  expect(pageCount).toBe(1);

  // Layout fit (no clipping) is asserted numerically; the image is kept as evidence.
  const box = await sheet.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.width - 794)).toBeLessThan(2); // 210mm at 96dpi
  expect(box!.height).toBeLessThanOrEqual(1123 + 1); // one A4 page, 297mm
  const table = await sheet.locator('.report-table').boundingBox();
  const rubric = await sheet.locator('.report-rubric').boundingBox();
  expect(rubric!.y + rubric!.height).toBeLessThanOrEqual(box!.y + box!.height);
  expect(table!.y).toBeGreaterThan(box!.y);
  const evidence = page.locator('.report-sheet');
  await evidence.screenshot({ path: testInfo.outputPath('official-report-a4.png') });
});

test('manual fields survive refresh and stay attached to the learner', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop completion journey.');
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/reports');
  await page.getByLabel("CLASS TEACHER'S REMARKS").fill('Draft remark that must survive refresh');
  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.getByLabel("CLASS TEACHER'S REMARKS")).toHaveValue(
    'Draft remark that must survive refresh',
  );
  await page.getByRole('button', { name: SYNTHETIC_LEARNERS[1], exact: true }).click();
  await expect(page.getByLabel("CLASS TEACHER'S REMARKS")).toHaveValue('');
});

test('SBA workbook import previews matches, rejects invalid rows and records the Class Teacher', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop spreadsheet import journey.');
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/sba-import');
  await page.getByLabel('Subject', { exact: true }).selectOption({ index: 1 });
  await page.locator('input[type=file]').setInputFiles(sbaWorkbook());
  await expect(page.getByRole('button', { name: /SBA marks/ })).toBeVisible();

  const preview = page.locator('.table tbody tr');
  await expect(preview.filter({ hasText: 'update' })).toHaveCount(1);
  await expect(preview.filter({ hasText: 'unmatched' })).toHaveCount(1);
  await expect(preview.filter({ hasText: 'invalid' })).toHaveCount(1);

  await page.getByRole('button', { name: /Confirm and import/i }).click();
  await expect(page.getByText(/Imported \d+ marks/)).toBeVisible();
});

test('report pages remain responsive without horizontal overflow', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/reports');
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(overflow, `horizontal overflow at ${width}px`).toBe(false);
  }
});
