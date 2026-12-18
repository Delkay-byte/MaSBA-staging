import { expect, test, type Page } from '@playwright/test';
import * as XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';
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
  // Let the debounced local save settle before reading or rewriting storage.
  await page.waitForTimeout(900);
}

interface StoredWorkspace {
  classes: { id: string; termId: string; name: string; level: string }[];
  learners: {
    id: string;
    classId: string;
    fullName: string;
    normalizedName: string;
    masterId?: string;
    admissionNumber?: string;
    status: string;
    [key: string]: unknown;
  }[];
  subjects: {
    id: string;
    classId: string;
    name: string;
    code: string;
    schemeId: string;
    includeInOverall: boolean;
    assignedToMe?: boolean;
    [key: string]: unknown;
  }[];
  schemes: {
    id: string;
    components: { id: string; name: string; kind: 'ca' | 'exam'; max: number; order: number }[];
    [key: string]: unknown;
  }[];
  marks: Record<
    string,
    { subjectId: string; learnerId: string; componentId: string; value: number }
  >;
  settings: { activeClassId?: string | null };
  [key: string]: unknown;
}

async function readWorkspace(page: Page): Promise<StoredWorkspace> {
  return page.evaluate(
    () =>
      new Promise<StoredWorkspace>((resolve, reject) => {
        const request = indexedDB.open('masba', 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('kv')) {
            request.result.createObjectStore('kv');
          }
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('kv', 'readonly');
          const get = tx.objectStore('kv').get('workspace');
          get.onerror = () => reject(get.error);
          get.onsuccess = () => {
            db.close();
            resolve(get.result as StoredWorkspace);
          };
        };
      }),
  );
}

async function writeWorkspace(page: Page, workspace: StoredWorkspace): Promise<void> {
  await page.evaluate(
    (value) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('masba', 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('kv')) {
            request.result.createObjectStore('kv');
          }
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(value, 'workspace');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    workspace,
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Marks Entry', exact: true })).toBeVisible();
}

function addFullMarksSubject(
  workspace: StoredWorkspace,
  subjectId: string,
  name: string,
  schemeId: string,
  schemeTemplate: StoredWorkspace['schemes'][number],
  now: string,
) {
  const cls = workspace.classes[0]!;
  const scheme = {
    ...structuredClone(schemeTemplate),
    id: schemeId,
    name: `${name} scheme`,
    createdAt: now,
    updatedAt: now,
  };
  workspace.schemes.push(scheme);
  workspace.subjects.push({
    id: subjectId,
    classId: cls.id,
    name,
    code: name.slice(0, 3).toUpperCase(),
    schemeId,
    includeInOverall: true,
    assignedToMe: true,
    createdAt: now,
    updatedAt: now,
  });
  for (const learner of workspace.learners.filter((row) => row.classId === cls.id)) {
    for (const component of scheme.components) {
      workspace.marks[`${subjectId}::${learner.id}::${component.id}`] = {
        subjectId,
        learnerId: learner.id,
        componentId: component.id,
        value: component.max,
      };
    }
  }
}

function sbaWorkbook(rows: Record<string, unknown>[]): string {
  const directory = path.join(process.cwd(), 'test-results', 'fixtures');
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'synthetic-sba-resolution.xlsx');
  const sheet = XLSX.utils.json_to_sheet(rows);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'SBA marks');
  fs.writeFileSync(file, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
  return file;
}

test('ten-subject report with a long name and remarks overflows cleanly onto A4 pages', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Print overflow verified at desktop viewport.');
  await enterApp(page);
  await importWorkbook(page);
  const workspace = await readWorkspace(page);
  const now = new Date().toISOString();
  const existingNames = new Set(workspace.subjects.map((row) => row.name));
  const extras = [
    'EWE',
    'SCIENCE',
    'HISTORY',
    'COMPUTING',
    'RELIGIOUS AND MORAL EDUCATION (RME)',
    'CREATIVE ARTS',
    'FRENCH',
    'GHANAIAN LANGUAGE',
  ].filter((name) => !existingNames.has(name));
  const template = workspace.schemes[0]!;
  extras.forEach((name, index) => {
    addFullMarksSubject(
      workspace,
      `extra_subject_${index}`,
      name,
      `extra_scheme_${index}`,
      template,
      now,
    );
  });
  for (const learner of workspace.learners) {
    learner.fullName =
      'SYNTHETIC LEARNER WITH A VERY LONG OFFICIAL NAME THAT MUST WRAP CLEANLY ON THE A4 REPORT SHEET AND NEVER CLIP';
  }
  await writeWorkspace(page, workspace);

  await page.goto('/#/reports');
  await page.getByLabel('Class-level heading').fill('UPPER PRIMARY');
  await page
    .getByLabel("CLASS TEACHER'S REMARKS")
    .fill('Long official remark that must flow across pages without clipping. '.repeat(45));
  await page.getByRole('button', { name: /Preview A4 report/i }).click();
  const sheet = page.locator('.report-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.report-table tbody tr:not(.report-total-row)')).toHaveCount(10);
  await expect(sheet).toContainText('SYNTHETIC LEARNER WITH A VERY LONG OFFICIAL NAME');
  await expect(sheet).toContainText('UPPER PRIMARY');
  const box = await sheet.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.width - 794)).toBeLessThan(2);
  // Content genuinely exceeds one A4 page instead of being clipped.
  expect(box!.height).toBeGreaterThan(1123);
  const layout = await sheet.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
  }));
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
  const rubric = await sheet.locator('.report-rubric').boundingBox();
  expect(rubric!.y + rubric!.height).toBeLessThanOrEqual(box!.y + box!.height + 1);

  await sheet.screenshot({ path: testInfo.outputPath('ten-subject-report-overflow.png') });
  const pdf = await page.pdf({ format: 'A4', landscape: false, printBackground: true });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  const pageCount = (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
  expect(pageCount).toBeGreaterThanOrEqual(2);
});

test('ambiguous learner name stops for manual resolution and imports the chosen learner', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'SBA mapping and manual resolution journey.');
  await enterApp(page);
  await importWorkbook(page);
  const workspace = await readWorkspace(page);
  const original = workspace.learners[0]!;
  workspace.learners.push({
    ...structuredClone(original),
    id: 'learner_duplicate_ama',
    masterId: 'learner_duplicate_ama',
    admissionNumber: 'SYN-DUP-002',
  });
  await writeWorkspace(page, workspace);

  await page.goto('/#/sba-import');
  const subjectSelect = page.getByLabel('Subject', { exact: true });
  await subjectSelect.selectOption({ index: 1 });
  const subjectId = await subjectSelect.inputValue();
  const file = sbaWorkbook([
    {
      'Learner Name': 'AMA MENSAH',
      'Test 1': 15,
      'Group Work': 8,
      'Test 2': 8,
      'Project Work': 8,
      'Terminal Exam': 70,
    },
    {
      'Learner Name': 'KOFI BOATENG',
      'Test 1': 12,
      'Group Work': 7,
      'Test 2': 7,
      'Project Work': 7,
      'Terminal Exam': 60,
    },
    {
      'Learner Name': 'AMA MENSA',
      'Test 1': 9,
      'Group Work': 5,
      'Test 2': 5,
      'Project Work': 5,
      'Terminal Exam': 50,
    },
  ]);
  await page.locator('input[type=file]').setInputFiles(file);
  const rows = page.locator('.table tbody tr');
  await expect(rows.nth(0)).toContainText('AMA MENSAH');
  await expect(rows.nth(0)).toContainText('ambiguous');
  await expect(rows.nth(2)).toContainText('AMA MENSA');
  await expect(rows.nth(2)).toContainText('unmatched');
  const matchSelect = page.getByLabel('Learner match for row 2');
  await matchSelect.selectOption('learner_duplicate_ama');
  await expect(rows.nth(0)).toContainText('—new');
  await page.getByRole('button', { name: /Confirm and import/i }).click();
  await expect(page.getByText(/Saved on this device only/i).first()).toBeVisible();
  await page.waitForTimeout(900);
  const updated = await readWorkspace(page);
  const imported = Object.values(updated.marks).filter(
    (mark) =>
      mark.subjectId === subjectId &&
      mark.learnerId === 'learner_duplicate_ama' &&
      mark.value === 15,
  );
  expect(imported.length).toBe(1);
  const otherMatches = Object.values(updated.marks).filter(
    (mark) => mark.subjectId === subjectId && mark.learnerId === original.id && mark.value === 15,
  );
  expect(otherMatches.length).toBe(0);
});

test('Basic 1-9 OWOP is hidden from current marks and the official report sheet', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Class curriculum configuration journey.');
  await enterApp(page);
  await importWorkbook(page);
  const workspace = await readWorkspace(page);
  const cls = workspace.classes[0]!;
  cls.level = 'Basic 6';
  const now = new Date().toISOString();
  addFullMarksSubject(
    workspace,
    'historical_owop',
    'OUR WORLD OUR PEOPLE (OWOP)',
    'historical_owop_scheme',
    workspace.schemes[0]!,
    now,
  );
  await writeWorkspace(page, workspace);

  await page.goto('/#/reports');
  await page.getByLabel('Class-level heading').fill('UPPER PRIMARY');
  await page.getByRole('button', { name: /Preview A4 report/i }).click();
  const sheet = page.locator('.report-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('UPPER PRIMARY');
  await expect(sheet).not.toContainText('OUR WORLD OUR PEOPLE');
  await expect(sheet).not.toContainText('OWOP');
  await expect(sheet.locator('.report-table tbody tr:not(.report-total-row)')).toHaveCount(2);
  await page.goto('/#/marks');
  await expect(page.getByRole('heading', { name: 'Marks Entry', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: /OWOP/i })).toHaveCount(0);
});

test('report fields entered while offline survive a network failure and app restart', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Offline restart journey verified on desktop.');
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/reports');
  await page.context().setOffline(true);
  const remarks = page.getByLabel("CLASS TEACHER'S REMARKS");
  await remarks.fill('Durable remark captured while the network is unavailable.');
  await expect(page.getByText(/Waiting to sync/i).first()).toBeVisible();
  await page.context().setOffline(false);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Official reports', exact: true })).toBeVisible();
  await expect(page.getByLabel("CLASS TEACHER'S REMARKS")).toHaveValue(
    'Durable remark captured while the network is unavailable.',
  );
});

test('a Class Teacher issues, reopens and reissues an immutable local PDF report', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Official issuance journey on desktop.');
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/reports');
  await page
    .locator('input[type=file][accept="image/png"]')
    .setInputFiles(path.join(process.cwd(), 'public', 'pwa-192.png'));
  await page.getByRole('button', { name: 'Confirm replacement' }).click();
  await expect(page.getByText('Signature v1')).toBeVisible();
  await page.getByLabel("CLASS TEACHER'S REMARKS").fill('Synthetic report remark.');
  await page.getByRole('button', { name: 'Issue Report' }).click();
  await page.getByRole('button', { name: 'Confirm issue' }).click();
  await expect(page.getByText(/Report version 1 issued on this device only/i)).toBeVisible();
  const issuedCard = page.locator('.card', { hasText: 'Issued reports' });
  await expect(issuedCard.getByRole('row', { name: /v1/ })).toHaveCount(1);
  await issuedCard
    .getByRole('button', { name: /Preview \/ print PDF/i })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: /Issued report PDF/i });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('iframe#issued-pdf-frame')).toHaveAttribute('src', /^blob:/);
  await dialog.getByRole('button', { name: /Close/i }).click();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Official reports', exact: true })).toBeVisible();
  await expect(issuedCard.getByRole('row', { name: /v1/ })).toHaveCount(1);
  await issuedCard.getByRole('button', { name: 'Reissue' }).first().click();
  const reissueDialog = page.getByRole('dialog', { name: /Reissue official report/i });
  await reissueDialog.locator('textarea').fill('Corrected synthetic remark.');
  await reissueDialog.getByRole('button', { name: 'Confirm issue' }).click();
  await expect(page.getByText(/Report version 2 issued on this device only/i)).toBeVisible();
  await expect(issuedCard.getByRole('row', { name: /v1/ })).toHaveCount(1);
  await expect(issuedCard.getByRole('row', { name: /v2.*reissue/i })).toHaveCount(1);
});
