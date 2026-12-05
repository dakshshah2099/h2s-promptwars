import { expect, test } from '@playwright/test';

test('Slice 05 smoke: redistribution tab displays Facility B -> Facility A proposal with constraint badges', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Regional Director/i }).click();

  await page.getByRole('button', { name: /Redistribution/ }).click();
  await expect(page.getByRole('heading', { name: /Smart Redistribution Proposals/ })).toBeVisible();
  await expect(page.getByText(/Batch B-X-01/).first()).toBeVisible();
  await expect(page.getByText(/Cold Chain OK/).first()).toBeVisible();
});
