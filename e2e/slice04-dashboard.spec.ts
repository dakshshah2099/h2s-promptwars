import { expect, test } from '@playwright/test';

test('Slice 04 smoke: classic 3-facility dashboard renders briefings, matrix, and batch expiry', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Regional Director/i }).click();

  await expect(page.getByText(/Facility A \(Metro Clinic\) projected to run out of Medicine X/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /14-Day Predictive Depletion Curve/ })).toBeVisible();

  await page.getByRole('button', { name: /Inventory & Stockouts/ }).click();
  await expect(page.getByRole('heading', { name: /Facility Inventory & Predictive Stockout Matrix/ })).toBeVisible();

  await page.getByRole('button', { name: /Expiry Prevention/ }).click();
  await expect(page.getByText('B-X-01')).toBeVisible();
});
