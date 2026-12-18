import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import { createLargeSyntheticWorkbook, largeSyntheticNames } from './workbook';
import { createClassWithRoster, enterApp, importWorkbook } from './app';

function mediaBox(pdf: Buffer): { width: number; height: number } | null {
  const match = pdf
    .toString('latin1')
    .match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/);
  if (!match) return null;
  return {
    width: Number(match[3]) - Number(match[1]),
    height: Number(match[4]) - Number(match[2]),
  };
}

function pageCount(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
}

async function openOrderOfMerit(page: Page) {
  await page.goto('/#/results');
  await page.getByRole('tab', { name: 'Order of Merit' }).click();
  await expect(page.getByText('A4 landscape class document')).toBeVisible();
}

async function finalizeEverything(page: Page) {
  await page.goto('/#/results');
  await page.getByRole('tab', { name: 'Finalization' }).click();
  const subjectFinalize = page.getByRole('button', { name: 'Finalize', exact: true });
  while ((await subjectFinalize.count()) > 0) {
    if (await subjectFinalize.first().isDisabled()) break;
    await subjectFinalize.first().click();
  }
  await page.getByRole('button', { name: /Finalize overall results/i }).click();
}

test('Order of Merit previews the school form and prints A4 landscape', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'PDF capture is checked on desktop.');
  await enterApp(page);
  await createClassWithRoster(page);
  await importWorkbook(page);
  await openOrderOfMerit(page);
  await expect(page.getByText('Draft / provisional').first()).toBeVisible();

  await page.getByRole('button', { name: /Preview A4 landscape/i }).click();
  const sheet = page.locator('.order-of-merit-preview-scroll .order-of-merit-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('ORDER OF MERIT BASIC 5');
  await expect(sheet).toContainText('NAME OF PUPILS');
  await expect(sheet).toContainText('ENG. LANG');
  await expect(sheet).toContainText('MATHS');
  await expect(sheet).toContainText('TOTAL');
  await expect(sheet).toContainText('POSITION IN CLASS');
  await expect(sheet).toContainText('DRAFT / PROVISIONAL');
  await expect(sheet.locator('.oom-table tbody tr')).toHaveCount(25);

  const pageBox = await sheet.locator('.order-of-merit-page').first().boundingBox();
  expect(pageBox).not.toBeNull();
  // A4 landscape at 96dpi: 297mm x 210mm.
  expect(Math.abs(pageBox!.width - 1122.5)).toBeLessThan(2);
  expect(Math.abs(pageBox!.height - 793.7)).toBeLessThan(2);

  const tableBox = await sheet.locator('.oom-table').boundingBox();
  expect(tableBox!.y + tableBox!.height).toBeLessThanOrEqual(pageBox!.y + pageBox!.height + 0.5);
  expect(tableBox!.x + tableBox!.width).toBeLessThanOrEqual(pageBox!.x + pageBox!.width + 0.5);

  // Header cells never overlap each other.
  const headers = await sheet.locator('.oom-table thead th').evaluateAll((cells) =>
    cells.map((cell) => {
      const rect = cell.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    }),
  );
  for (let index = 1; index < headers.length; index += 1) {
    expect(headers[index].left).toBeGreaterThanOrEqual(headers[index - 1].right - 1);
  }

  const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  fs.writeFileSync('test-results/oom-draft.pdf', pdf);
  await testInfo.attach('order-of-merit-draft.pdf', { body: pdf, contentType: 'application/pdf' });
  const box = mediaBox(pdf);
  expect(box).not.toBeNull();
  expect(Math.abs(box!.width - 842)).toBeLessThan(3);
  expect(Math.abs(box!.height - 595)).toBeLessThan(3);
  expect(pageCount(pdf)).toBe(1);

  await sheet.screenshot({ path: testInfo.outputPath('order-of-merit-draft-a4-landscape.png') });
});

test('a larger class continues on a second page without losing learners', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'PDF capture is checked on desktop.');
  await enterApp(page);
  await createClassWithRoster(page, { names: largeSyntheticNames(40) });
  await importWorkbook(page, createLargeSyntheticWorkbook(40));
  await openOrderOfMerit(page);
  await page.getByRole('button', { name: /Preview A4 landscape/i }).click();
  const sheet = page.locator('.order-of-merit-preview-scroll .order-of-merit-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.order-of-merit-page')).toHaveCount(2);
  await expect(sheet.locator('.oom-table tbody tr')).toHaveCount(40);
  // The heading and column headers repeat on the continuation page.
  const second = sheet.locator('.order-of-merit-page').nth(1);
  await expect(second.getByText('NAME OF PUPILS')).toBeVisible();
  await expect(second.getByText('POSITION IN CLASS')).toBeVisible();
  // A long synthetic name is printed in full.
  await expect(sheet.getByText(/LONG-NAME-40/)).toBeVisible();

  const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
  fs.writeFileSync('test-results/oom-large.pdf', pdf);
  await testInfo.attach('order-of-merit-40-learners.pdf', {
    body: pdf,
    contentType: 'application/pdf',
  });
  expect(pageCount(pdf)).toBe(2);
  const box = mediaBox(pdf);
  expect(Math.abs(box!.width - 842)).toBeLessThan(3);
  expect(Math.abs(box!.height - 595)).toBeLessThan(3);
  // The print layout itself: every page fits the A4 height and no table is clipped.
  await page.emulateMedia({ media: 'print' });
  const printed = await page.locator('.oom-print-root .order-of-merit-page').evaluateAll((nodes) =>
    nodes.map((node) => {
      const pageRect = node.getBoundingClientRect();
      const tableRect = node.querySelector('.oom-table')!.getBoundingClientRect();
      return {
        pageHeight: pageRect.height,
        pageWidth: pageRect.width,
        tableBottom: tableRect.bottom - pageRect.top,
      };
    }),
  );
  expect(printed).toHaveLength(2);
  for (const entry of printed) {
    expect(Math.abs(entry.pageWidth - 1122.5)).toBeLessThan(2);
    expect(entry.pageHeight).toBeLessThanOrEqual(793.7 + 0.5);
    expect(entry.tableBottom).toBeLessThanOrEqual(793.7 + 0.5);
  }
  await page
    .locator('.oom-print-root .order-of-merit-page')
    .first()
    .screenshot({
      path: testInfo.outputPath('order-of-merit-40-learners-print-page.png'),
    });
  await page.emulateMedia({ media: 'screen' });
  await sheet.screenshot({ path: testInfo.outputPath('order-of-merit-40-learners.png') });
});

test('official issue needs finalized results and a reprint keeps the issued date', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Desktop issue journey.');
  await enterApp(page);
  await createClassWithRoster(page);
  await importWorkbook(page);
  await finalizeEverything(page);
  await openOrderOfMerit(page);
  await expect(page.getByText('Official results')).toBeVisible();

  await page.getByLabel('Date of issue').fill('2026-12-17');
  await page.getByRole('button', { name: /Issue Order of Merit/i }).click();
  await expect(page.getByRole('heading', { name: 'Issue Order of Merit' })).toBeVisible();
  await page.getByRole('button', { name: /Confirm issue/i }).click();
  await expect(page.getByRole('cell', { name: '17 DEC 2026' })).toBeVisible();

  // The date control changes, but the issued snapshot keeps its own date.
  await page.getByLabel('Date of issue').fill('2026-12-18');
  await page.getByRole('button', { name: /View \/ reprint/i }).click();
  const sheet = page.locator('.order-of-merit-preview-scroll .order-of-merit-sheet');
  await expect(sheet).toContainText('17 DEC 2026');
  await expect(sheet).not.toContainText('18 DEC 2026');
  await expect(sheet).not.toContainText('DRAFT / PROVISIONAL');
  await sheet.screenshot({ path: testInfo.outputPath('order-of-merit-official-issued.png') });
  const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
  fs.writeFileSync('test-results/oom-official.pdf', pdf);
  expect(pageCount(pdf)).toBe(1);
  const box = mediaBox(pdf);
  expect(Math.abs(box!.width - 842)).toBeLessThan(3);
  expect(Math.abs(box!.height - 595)).toBeLessThan(3);

  // Recovery after a browser restart: the issued snapshot comes back from IndexedDB.
  await page.reload();
  await page.getByRole('tab', { name: 'Order of Merit' }).click();
  await expect(page.getByRole('cell', { name: '17 DEC 2026' })).toBeVisible();
  await expect(page.getByRole('button', { name: /View \/ reprint/i })).toBeVisible();
});

test('Order of Merit stays usable at desktop, tablet and mobile widths', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'The test itself checks 1440, 768 and 390 widths.');
  await enterApp(page);
  await createClassWithRoster(page);
  await importWorkbook(page);
  await openOrderOfMerit(page);
  await page.getByRole('button', { name: /Preview A4 landscape/i }).click();
  await expect(page.locator('.order-of-merit-preview-scroll .order-of-merit-sheet')).toBeVisible();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(overflow, `horizontal overflow at ${width}px`).toBe(false);
    await expect(page.locator('.order-of-merit-preview-scroll')).toBeVisible();
    await page.screenshot({ path: `test-results/oom-responsive-${width}.png` });
  }
});
