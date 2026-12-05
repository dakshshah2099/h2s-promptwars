import { expect, test } from '@playwright/test';

test('AI Copilot, Briefing Enrichment, and Executive Transfer Memo work in offline fallback mode', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Regional Director/i }).click();

  const copilotInput = page.getByLabel(/Ask AI Supply Copilot/i);
  await copilotInput.fill('Which facility runs out first?');
  await page.getByRole('button', { name: /Ask Copilot/i }).click();

  await expect(page.getByText(/FALLBACK · deterministic-fallback/i)).toBeVisible();
  await expect(page.getByText(/Facility A/).first()).toBeVisible();

  await page.getByRole('button', { name: /Enrich Briefings with AI/i }).click();
  await expect(page.getByText(/FALLBACK/i).first()).toBeVisible();

  await page.getByRole('button', { name: /Redistribution/ }).click();
  await page.getByRole('button', { name: /AI Memo/i }).first().click();

  const dialog = page.locator('dialog[open]');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/# Supply Intelligence Authorization Memo/)).toBeVisible();
});
