export function formatSimDate(
  simDay: number,
  anchorDateIso?: string,
  authMode: 'demo' | 'prod' = 'demo',
): string {
  if (authMode !== 'prod' || !anchorDateIso) {
    return `Day ${simDay}`;
  }
  const base = new Date(`${anchorDateIso}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return `Day ${simDay}`;
  }
  const target = new Date(base.getTime() + simDay * 86_400_000);
  return target.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
