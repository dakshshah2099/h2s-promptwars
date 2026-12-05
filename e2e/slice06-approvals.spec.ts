import { expect, test } from '@playwright/test';

test('Slice 06 smoke: officer modifies/approves transfer and sees In-Transit Shipment + Audit Log', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Supply Officer/i }).click();

  await page.getByRole('button', { name: /Redistribution/ }).click();
  await page.getByRole('button', { name: /Modify/ }).first().click();

  await page.getByRole('spinbutton', { name: /Transfer Quantity/i }).fill('20');
  await page.getByRole('button', { name: /Confirm & Dispatch/i }).click();

  await expect(page.getByText(/Active In-Transit Shipments \(1\)/)).toBeVisible();

  await page.getByRole('button', { name: /Audit Log/ }).click();
  await expect(page.getByText('TRANSFER_MODIFIED').first()).toBeVisible();
});
