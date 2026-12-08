import { expect, test } from '@playwright/test';
import { SAMPLE_CSV_TEMPLATE } from '../src/engine/importExport.js';

test('Slice 11 smoke: director opens Import/Export dialog and imports flat CSV snapshot', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Regional Director/i }).click();

  await page.getByRole('button', { name: /Import \/ Export/i }).click();
  await expect(page.getByRole('heading', { name: /Import & Export Network Data/i })).toBeVisible();

  await page.getByRole('tab', { name: /CSV \/ JSON/i }).click();
  await page.getByLabel(/Or paste CSV/i).fill(SAMPLE_CSV_TEMPLATE);
  await page.getByRole('button', { name: /Import Data/i }).click();

  await expect(page.getByText(/Facility B \(District Hospital\)/).first()).toBeVisible();
  await page.getByRole('button', { name: /Audit Log/ }).click();
  await expect(page.getByText('DATASET_IMPORTED').first()).toBeVisible();
});
