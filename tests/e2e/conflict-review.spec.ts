import { expect, test, type Page } from '@playwright/test';
import { createSyntheticWorkbook } from './workbook';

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
}

/** Seeds one synthetic snapshot conflict directly into the offline stores. */
async function seedConflict(page: Page) {
  const stamp = '2026-01-01T00:00:00.000Z';
  const workspace = (fullName: string) => ({
    schemaVersion: 1,
    revision: 1,
    academicYears: [{ id: 'year_e2e', name: '2026/2027', createdAt: stamp, updatedAt: stamp }],
    terms: [
      {
        id: 'term_e2e',
        academicYearId: 'year_e2e',
        name: 'First Term',
        sequence: 1,
        createdAt: stamp,
        updatedAt: stamp,
      },
    ],
    classes: [
      {
        id: 'class_e2e',
        termId: 'term_e2e',
        name: 'Synthetic Class',
        level: 'Basic 1',
        createdAt: stamp,
        updatedAt: stamp,
      },
    ],
    learners: [
      {
        id: 'learner_e2e',
        classId: 'class_e2e',
        fullName,
        normalizedName: fullName.toLowerCase(),
        gender: 'unspecified',
        status: 'active',
        createdAt: stamp,
        updatedAt: stamp,
      },
    ],
    subjects: [],
    schemes: [],
    marks: {},
    finalizations: {},
    audits: [],
    interventions: [],
    observations: [],
    riskAcknowledgements: [],
    settings: {
      teacherName: 'Synthetic Teacher',
      schoolName: 'Synthetic School',
      passThreshold: null,
      defaultSchemeId: null,
      overallWeighting: 'equal',
      subjectWeights: {},
      strengthThreshold: 70,
      supportThreshold: 40,
      targetThreshold: 60,
      declineThreshold: 5,
      lockTimeoutMinutes: 15,
      activeAcademicYearId: 'year_e2e',
      activeTermId: 'term_e2e',
      activeClassId: 'class_e2e',
    },
    createdAt: stamp,
    updatedAt: stamp,
  });
  const changes = [{ entityType: 'learner', entityId: 'learner_e2e', action: 'update' }];
  const payload = {
    localJson: JSON.stringify(workspace('Local Synthetic Name')),
    cloudJson: JSON.stringify(workspace('Cloud Synthetic Name')),
    baseJson: JSON.stringify(workspace('Original Synthetic Name')),
    changes,
  };
  await page.evaluate(
    ({ localJson, cloudJson, baseJson, changes }) =>
      new Promise<void>((resolve, reject) => {
        const conflict = {
          operationId: 'e2e-conflict-op',
          localWorkspaceJson: localJson,
          baseWorkspaceJson: baseJson,
          serverWorkspaceJson: cloudJson,
          serverRevision: 4,
          serverSnapshotRevision: 4,
          baseRevision: 1,
          changes,
          detectedAt: new Date().toISOString(),
        };
        const operation = {
          operationId: 'e2e-conflict-op',
          clientId: 'e2e-client',
          baseRevision: 1,
          workspaceJson: localJson,
          baseWorkspaceJson: baseJson,
          changes,
          status: 'conflict',
          retryCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        const openOffline = indexedDB.open('masba-offline');
        openOffline.onerror = () => reject(openOffline.error);
        openOffline.onsuccess = () => {
          const offlineDb = openOffline.result;
          const tx = offlineDb.transaction(['conflicts', 'outbox'], 'readwrite');
          tx.objectStore('conflicts').put(conflict);
          tx.objectStore('outbox').put(operation);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    payload,
  );
}

test('conflict comparison shows both versions without knowing the choice yet', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await seedConflict(page);
  await page.reload();
  await page.goto('/#/settings');

  await expect(page.getByText('Conflicting records')).toBeVisible();
  // The in-page duplicate sections card is gone; the bottom-bar menu remains.
  await expect(page.getByRole('heading', { name: 'All sections' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Review this conflict' }).click();

  const review = page.getByTestId('conflict-review');
  await expect(review).toBeVisible();
  await expect(review).toContainText('Local Synthetic Name');
  await expect(review).toContainText('Cloud Synthetic Name');

  await review.getByRole('button', { name: 'Use cloud copy' }).click();
  await expect(review).toContainText('will replace');
  await expect(review.getByRole('button', { name: /Confirm: use cloud copy/ })).toBeVisible();
});

for (const width of [320, 390, 768, 1280]) {
  test(`conflict comparison is not clipped at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await enterApp(page);
    await importWorkbook(page);
    await seedConflict(page);
    await page.reload();
    await page.goto('/#/settings');
    await page.getByRole('button', { name: 'Review this conflict' }).click();
    await expect(page.getByTestId('conflict-review')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
}
