import { expect, test } from '@playwright/test';

test('Slice 01 smoke: app shell loads and connects to /api/health', async ({ page, request }) => {
  const health = await request.get('/api/health');
  expect(health.ok()).toBe(true);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /MedPulse AI/ })).toBeVisible();
});
