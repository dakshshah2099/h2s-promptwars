import type { FacilityMedicineForecast } from '../engine/types.js';

interface DepletionChartProps {
  forecasts: FacilityMedicineForecast[];
  selectedKey: string;
  onSelectKey: (key: string) => void;
}

export function DepletionChart({ forecasts, selectedKey, onSelectKey }: DepletionChartProps) {
  const active =
    forecasts.find((f) => `${f.facilityId}::${f.medicineId}` === selectedKey) ?? forecasts[0];

  if (!active || active.series14d.length === 0) {
    return null;
  }

  const width = 960;
  const height = 220;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 32;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxStock = Math.max(
    active.onHandStock,
    ...active.series14d.map((p) => p.projectedOnHand),
    10,
  );
  const points = active.series14d;
  const xFor = (idx: number) => padL + (idx / Math.max(1, points.length - 1)) * plotW;
  const yFor = (val: number) => padT + plotH - (val / maxStock) * plotH;

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.projectedOnHand).toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${xFor(points.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  return (
    <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5DFD3] pb-3.5">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
            14-Day Predictive Depletion Curve
          </h2>
          <p className="text-xs text-[#57534E] tabular-nums">
            On-Hand {active.onHandStock} · Demand {active.avgDailyDemand}/day (
            {active.trendPct >= 0 ? `+${active.trendPct}%` : `${active.trendPct}%`}) · Supply{' '}
            {active.daysOfSupply}d
          </p>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-[#57534E]">
          <span>Series</span>
          <select
            aria-label="Select facility and medicine forecast series"
            value={`${active.facilityId}::${active.medicineId}`}
            onChange={(e) => onSelectKey(e.target.value)}
            className="rounded-lg border border-[#D4CBBC] bg-[#FBFBF9] px-2.5 py-1.5 text-xs font-medium text-[#1C1917]"
          >
            {forecasts.map((f) => {
              const key = `${f.facilityId}::${f.medicineId}`;
              return (
                <option key={key} value={key}>
                  {f.facilityName} — {f.medicineName} ({f.riskLevel})
                </option>
              );
            })}
          </select>
        </label>
      </div>

      <div className="mt-4 overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-56 w-full min-w-[460px]"
          role="img"
          aria-label={`14-day depletion forecast for ${active.facilityName} ${active.medicineName}`}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + plotH * (1 - t);
            const val = Math.round(maxStock * t);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#E5DFD3" strokeWidth="1" />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#8C5A2B] text-[10px] tabular-nums"
                >
                  {val}
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill="#7B2CBF" fillOpacity="0.1" />
          <path d={linePath} fill="none" stroke="#7B2CBF" strokeWidth="2.5" strokeLinejoin="round" />

          {points.map((p, i) => {
            const cx = xFor(i);
            const cy = yFor(p.projectedOnHand);
            const isZero = p.projectedOnHand <= 0.1;
            return (
              <g key={p.day}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={isZero ? 4.5 : 3}
                  fill={isZero ? '#dc2626' : '#7B2CBF'}
                />
                {i % 2 === 0 && (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    className="fill-[#57534E] text-[10px] tabular-nums"
                  >
                    D{p.day}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
