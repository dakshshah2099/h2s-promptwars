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
  await dialog.getByRole('button', { name: /Close/i }).click();

  await page.getByRole('button', { name: /Overview & AI Briefings/ }).click();
  await expect(page.getByRole('button', { name: /Mute voice reply/i })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /Mute voice reply/i }).click();
  await expect(page.getByRole('button', { name: /Enable voice reply/i })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: /Start voice command/i })).toBeVisible();

  await page.getByRole('button', { name: /Advance simulation \+3d/i }).click();
  await expect(page.getByText(/Advanced simulation \+3d to Day 3/i)).toBeVisible();
  await expect(page.getByRole('banner').getByText(/^Day 3$/)).toBeVisible();
});
