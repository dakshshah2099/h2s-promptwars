import { expect, test } from '@playwright/test';

test('Slice 10 smoke: director switches to 6-facility regional grid and injects a shock', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Regional Director/i }).click();

  await page.getByLabel(/Active scenario preset/i).selectOption('regional-6-facility');
  await expect(
    page.getByRole('heading', { name: 'Central Medical Depot', exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: /^Shock$/i }).click();
  await page.getByRole('button', { name: /Trigger Shock/i }).click();

  await page.getByRole('button', { name: /Audit Log/ }).click();
  await expect(page.getByText('SHOCK_INJECTED').first()).toBeVisible();
});
