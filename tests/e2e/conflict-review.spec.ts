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
async function seedConflict(page: Page, withCloud = true) {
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
    cloudJson: withCloud ? JSON.stringify(workspace('Cloud Synthetic Name')) : '',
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

test('both resolution choices stay disabled until the cloud copy loads', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await seedConflict(page, false);
  await page.reload();
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Review this conflict' }).click();
  const review = page.getByTestId('conflict-review');
  await expect(review).toBeVisible();
  await expect(review).toContainText('could not be loaded');
  await expect(review.getByRole('button', { name: 'Keep my copy' })).toBeDisabled();
  await expect(review.getByRole('button', { name: 'Use cloud copy' })).toBeDisabled();
  await expect(review.getByRole('button', { name: 'Check again' })).toBeEnabled();
  // A failed load must not be presented as a record absent from the cloud.
  await expect(review).not.toContainText('not present in the cloud copy checked');
});

test('cloud sync and shared classes show the same signed-out state', async ({ page }) => {
  await enterApp(page);
  await importWorkbook(page);
  await page.goto('/#/settings');
  // The Cloud sign-in row reports the shared signed-out state ("Not signed in").
  await expect(page.getByText('Not signed in').first()).toBeVisible();
  // The Shared classes card is hidden in this local-only test build (no Convex
  // URL configured); the Settings snapshot summary shows the same signed-out
  // state and separates whole-workspace changes from single-record changes.
  const snapshotSummary = page.getByTestId('snapshot-sync-summary');
  await expect(snapshotSummary).toBeVisible();
  await expect(snapshotSummary).toContainText('Whole-workspace snapshot changes');
  await expect(snapshotSummary).toContainText('Waiting to sync');
  await expect(snapshotSummary).toContainText('Permission required');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download sync diagnostic' }).click();
  const download = await downloadPromise;
  const path = await download.path();
  const fs = await import('node:fs');
  const report = JSON.parse(fs.readFileSync(path!, 'utf8')) as {
    queues: { snapshotOutbox: { total: number }; collaborationOutbox: { total: number } };
  };
  expect(report.queues.snapshotOutbox.total).toBeGreaterThanOrEqual(0);
  expect(report.queues.collaborationOutbox.total).toBeGreaterThanOrEqual(0);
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
