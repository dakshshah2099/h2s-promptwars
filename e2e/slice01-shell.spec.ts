import { expect, test } from '@playwright/test';

test('Slice 01 smoke: app shell loads and connects to /api/health', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'MedPulse AI' })).toBeVisible();
  await expect(page.getByText(/System Ready · Day 0 · DEMO/)).toBeVisible();
});
