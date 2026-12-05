import { expect, test } from '@playwright/test';

test('Slice 02 smoke: demo role sign-in persists across reload and signs out cleanly', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'MedPulse AI Sign In' })).toBeVisible();

  await page.getByRole('button', { name: /Regional Director/i }).click();
  await expect(page.getByRole('banner').getByText('Dr. Elena Vance')).toBeVisible();
  await expect(page.getByRole('banner').getByText('DIRECTOR')).toBeVisible();

  // Session persists across reload
  await page.reload();
  await expect(page.getByRole('banner').getByText('Dr. Elena Vance')).toBeVisible();

  // Sign out returns to login screen
  await page.getByRole('button', { name: /Sign Out/i }).click();
  await expect(page.getByRole('heading', { name: 'MedPulse AI Sign In' })).toBeVisible();
});
