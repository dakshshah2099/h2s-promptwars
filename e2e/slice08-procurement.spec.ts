import { expect, test } from '@playwright/test';

test('Slice 08 smoke: rejecting transfer triggers procurement netting recalculation and PO approval', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Supply Officer/i }).click();

  await page.getByRole('button', { name: /Redistribution/ }).click();
  await page.getByRole('button', { name: /Reject/ }).first().click();

  await page.getByRole('button', { name: /Procurement/ }).click();
  await expect(page.getByRole('heading', { name: /Intelligent Procurement Plan/ })).toBeVisible();

  await page.getByRole('button', { name: /Approve PO/i }).first().click();
  await expect(page.getByRole('heading', { name: /Scheduled Purchase Orders \(1\)/ })).toBeVisible();
});
