import { expect, test } from '@playwright/test';

test('Slice 09 smoke: approving transfer and advancing +3d delivers shipment and updates Day', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Regional Director/i }).click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByRole('banner').getByText(/^Day 0$/)).toBeVisible();

  await page.getByRole('button', { name: /Redistribution/ }).click();
  await page.getByRole('button', { name: /Approve/ }).first().click();
  await expect(page.getByText(/Active In-Transit Shipments \(1\)/)).toBeVisible();

  await page.getByRole('button', { name: /\+3d/ }).click();
  await expect(page.getByRole('banner').getByText(/^Day 3$/)).toBeVisible();
  await expect(page.getByText(/Active In-Transit Shipments \(0\)/)).toBeVisible();
});
