import { expect, test } from '@playwright/test';

test('Slice 07 smoke: network flow map renders nodes and updates side panel on click', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Regional Director/i }).click();

  await expect(page.getByRole('heading', { name: /Orienteering Facility & Course Map/ })).toBeVisible();
  await page.getByRole('button', { name: /Zoom in map/i }).click();
  await expect(page.getByText('125%')).toBeVisible();
  await page.getByRole('button', { name: /Reset map view/i }).click();
  await expect(page.getByText('100%')).toBeVisible();

  // Wheel zoom on map must not scroll the outer page
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const mapSvg = page.getByRole('img', { name: /Interactive facility redistribution course map/i });
  const box = await mapSvg.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -120);
  }
  await expect(page.getByText('115%')).toBeVisible();
  const scrollAfter = await page.evaluate(() => window.scrollY);
  expect(scrollAfter).toBe(scrollBefore);
  await page.getByRole('button', { name: /Reset map view/i }).click();

  await page.getByRole('button', { name: /Inspect Facility B/i }).click();
  await expect(
    page.getByRole('heading', { name: 'Facility B (District Hospital)', exact: true }),
  ).toBeVisible();
});
