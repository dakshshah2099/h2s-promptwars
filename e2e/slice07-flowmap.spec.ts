import { expect, test } from '@playwright/test';

test('Slice 07 smoke: network flow map renders nodes and updates side panel on click', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Regional Director/i }).click();

  await expect(page.getByRole('heading', { name: /Orienteering Facility & Course Map/ })).toBeVisible();
  await page.getByRole('button', { name: /Inspect Facility B/i }).click();
  await expect(
    page.getByRole('heading', { name: 'Facility B (District Hospital)', exact: true }),
  ).toBeVisible();
});
