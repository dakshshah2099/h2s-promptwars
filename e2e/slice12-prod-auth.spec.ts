import { expect, test } from '@playwright/test';

test('Slice 12 smoke: prod mode login UI shows SMTP OTP & Google OAuth with zero demo cards', async ({ page }) => {
  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        schemaVersion: 5,
        authMode: 'prod',
        scenarioId: 'classic-3-facility',
        currentSimDay: 0,
      }),
    });
  });

  await page.goto('/');
  await expect(page.getByText(/PROD mode/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /Send Verification Code/i })).toBeVisible();
  await expect(page.getByRole('link', { name: /Continue with Google/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Regional Director/i })).toHaveCount(0);
});
