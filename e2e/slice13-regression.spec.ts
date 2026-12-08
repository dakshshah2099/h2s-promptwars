import { expect, test } from '@playwright/test';
import { SAMPLE_CSV_TEMPLATE } from '../src/engine/importExport.js';

test('Slice 13 cross-slice regression: full RBAC, 3-facility demo, transfer, step, 6-facility shock, CSV import & mobile layout', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto('/');

  // 1. Pharmacist RBAC read-only check
  await page.getByRole('button', { name: /Facility Pharmacist/i }).click();
  await page.getByRole('button', { name: /Redistribution/ }).click();
  await expect(page.getByText(/Read-only Pharmacist view/i)).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // 2. Director full workflow
  await page.getByRole('button', { name: /Regional Director/i }).click();
  await page.getByLabel(/Active scenario preset/i).selectOption('regional-6-facility');
  await page.getByLabel(/Active scenario preset/i).selectOption('classic-3-facility');
  await expect(page.getByRole('banner').getByText(/^Day 0$/)).toBeVisible();

  // Verify 3-facility classic demo briefing
  await expect(page.getByText(/Facility A \(Metro Clinic\) projected to run out of Medicine X/)).toBeVisible();

  // Approve transfer & advance +3d
  await page.getByRole('button', { name: /Redistribution/ }).click();
  await page.getByRole('button', { name: /Approve/ }).first().click();
  await expect(page.getByText(/Active In-Transit Shipments \(1\)/)).toBeVisible();
  await page.getByRole('button', { name: /\+3d/ }).click();
  await expect(page.getByRole('banner').getByText(/^Day 3$/)).toBeVisible();
  await expect(page.getByText(/Active In-Transit Shipments \(0\)/)).toBeVisible();

  // Switch to 6-facility regional grid & inject shock
  await page.getByLabel(/Active scenario preset/i).selectOption('regional-6-facility');
  await page.getByRole('button', { name: /Overview & AI Briefings/ }).click();
  await expect(page.getByRole('heading', { name: 'Central Medical Depot', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Shock$/i }).click();
  await page.getByRole('button', { name: /Trigger Shock/i }).click();

  // CSV Import round-trip
  await page.getByRole('button', { name: /Import \/ Export/i }).click();
  await page.getByRole('tab', { name: /CSV \/ JSON/i }).click();
  await page.getByLabel(/Or paste CSV/i).fill(SAMPLE_CSV_TEMPLATE);
  await page.getByRole('button', { name: /Import Data/i }).click();

  // Audit log captures all operations
  await page.getByRole('button', { name: /Audit Log/ }).click();
  await expect(page.getByText('DATASET_IMPORTED').first()).toBeVisible();
  await expect(page.getByText('SHOCK_INJECTED').first()).toBeVisible();

  // Narrow viewport responsiveness check
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /Overview & AI Briefings/ }).click();
  await expect(page.getByRole('heading', { name: 'MedPulse AI' })).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
