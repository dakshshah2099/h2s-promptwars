import { useState } from 'react';
import type { FacilityMedicineForecast } from '../engine/types.js';

interface DepletionChartProps {
  forecasts: FacilityMedicineForecast[];
  selectedKey: string;
  onSelectKey: (key: string) => void;
}

const SERIES_COLORS = ['#7B2CBF', '#8C5A2B', '#0F766E', '#B45309', '#1D4ED8', '#BE123C'];

function formatCount(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function DepletionChart({ forecasts, selectedKey, onSelectKey }: DepletionChartProps) {
  const [selectedPointKey, setSelectedPointKey] = useState<string | null>(null);

  if (forecasts.length === 0) {
    return null;
  }

  // Unique facilities present in current scenario
  const facilities: Array<{ id: string; name: string }> = [];
  const seenFac = new Set<string>();
  for (const f of forecasts) {
    if (!seenFac.has(f.facilityId)) {
      seenFac.add(f.facilityId);
      facilities.push({ id: f.facilityId, name: f.facilityName });
    }
  }

  const [rawFacId, rawMedId] = selectedKey.split('::');
  const activeFacilityId =
    facilities.find((f) => f.id === rawFacId)?.id ?? facilities[0]!.id;
  const facilityForecasts = forecasts.filter((f) => f.facilityId === activeFacilityId);

  if (facilityForecasts.length === 0) {
    return null;
  }

  const isLayered = rawMedId === 'ALL';
  const activeSingle = isLayered
    ? null
    : facilityForecasts.find((f) => f.medicineId === rawMedId) ?? facilityForecasts[0]!;

  const visibleSeries = isLayered ? facilityForecasts : activeSingle ? [activeSingle] : [];
  const activeSeriesValue = isLayered ? 'ALL' : activeSingle?.medicineId ?? 'ALL';

  const maxStock = Math.max(
    10,
    ...visibleSeries.flatMap((s) => [
      s.onHandStock,
      ...s.series14d.map((p) => p.projectedOnHand),
    ]),
  );

  const dayCount = visibleSeries[0]?.series14d.length ?? 0;
  if (dayCount === 0) {
    return null;
  }

  const width = 960;
  const height = 240;
  const padL = 46;
  const padR = 20;
  const padT = 26;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xFor = (idx: number) => padL + (idx / Math.max(1, dayCount - 1)) * plotW;
  const yFor = (val: number) => padT + plotH - (val / maxStock) * plotH;

  function handleFacilityChange(nextFacId: string) {
    setSelectedPointKey(null);
    const nextFacStock = forecasts.filter((f) => f.facilityId === nextFacId);
    if (isLayered) {
      onSelectKey(`${nextFacId}::ALL`);
      return;
    }
    const matchingMed = nextFacStock.find((f) => f.medicineId === activeSeriesValue);
    onSelectKey(`${nextFacId}::${matchingMed?.medicineId ?? 'ALL'}`);
  }

  function handleMedicineChange(nextMedId: string) {
    setSelectedPointKey(null);
    onSelectKey(`${activeFacilityId}::${nextMedId}`);
  }

  // Resolve currently selected point across visible series
  let selectedCallout: {
    cx: number;
    cy: number;
    day: number;
    count: number;
    medicineName: string;
    color: string;
  } | null = null;

  visibleSeries.forEach((series, sIdx) => {
    const color = SERIES_COLORS[sIdx % SERIES_COLORS.length]!;
    series.series14d.forEach((pt, pIdx) => {
      if (`${series.medicineId}::${pt.day}` === selectedPointKey) {
        selectedCallout = {
          cx: xFor(pIdx),
          cy: yFor(pt.projectedOnHand),
          day: pt.day,
          count: pt.projectedOnHand,
          medicineName: series.medicineName,
          color,
        };
      }
    });
  });

  const activeFacName =
    facilities.find((f) => f.id === activeFacilityId)?.name ?? facilityForecasts[0]!.facilityName;

  return (
    <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5DFD3] pb-3.5">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
            14-Day Predictive Depletion Curve
          </h2>
          {activeSingle ? (
            <p className="text-xs text-[#57534E] tabular-nums">
              {activeSingle.facilityName} · {activeSingle.medicineName}: On-Hand{' '}
              <strong>{activeSingle.onHandStock}</strong> · Demand {activeSingle.avgDailyDemand}/d (
              {activeSingle.trendPct >= 0
                ? `+${activeSingle.trendPct}%`
                : `${activeSingle.trendPct}%`}
              ) · Supply {activeSingle.daysOfSupply}d
            </p>
          ) : (
            <p className="text-xs text-[#57534E] tabular-nums">
              {activeFacName} · Layered view ({visibleSeries.length} stocked commodities). Click any
              plot point to inspect exact unit count.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-[#57534E]">
          <label className="flex items-center gap-1.5">
            <span>Facility</span>
            <select
              aria-label="Select facility for depletion curve"
              value={activeFacilityId}
              onChange={(e) => handleFacilityChange(e.target.value)}
              className="rounded-lg border border-[#D4CBBC] bg-[#FBFBF9] px-2.5 py-1.5 text-xs font-medium text-[#1C1917]"
            >
              {facilities.map((fac) => (
                <option key={fac.id} value={fac.id}>
                  {fac.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5">
            <span>Stock</span>
            <select
              aria-label="Select stocked commodity or layered view"
              value={activeSeriesValue}
              onChange={(e) => handleMedicineChange(e.target.value)}
              className="rounded-lg border border-[#D4CBBC] bg-[#FBFBF9] px-2.5 py-1.5 text-xs font-medium text-[#1C1917]"
            >
              <option value="ALL">All Commodities (Layered · {facilityForecasts.length})</option>
              {facilityForecasts.map((f) => (
                <option key={f.medicineId} value={f.medicineId}>
                  {f.medicineName} ({f.onHandStock}u · {f.riskLevel})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Interactive commodity layer toggles for the selected facility */}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => handleMedicineChange('ALL')}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition-colors ${
            isLayered
              ? 'border-[#7B2CBF] bg-[#F5EEFC] text-[#7B2CBF]'
              : 'border-[#E5DFD3] bg-[#FBFBF9] text-[#57534E] hover:border-[#D4CBBC]'
          }`}
        >
          All Stock ({facilityForecasts.length})
        </button>
        {facilityForecasts.map((f, idx) => {
          const color = SERIES_COLORS[idx % SERIES_COLORS.length]!;
          const isSelected = !isLayered && activeSingle?.medicineId === f.medicineId;
          return (
            <button
              key={f.medicineId}
              type="button"
              onClick={() => handleMedicineChange(isSelected ? 'ALL' : f.medicineId)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-medium transition-colors tabular-nums ${
                isSelected
                  ? 'border-[#1C1917] bg-[#F4F1EA] font-semibold text-[#1C1917]'
                  : 'border-[#E5DFD3] bg-white text-[#57534E] hover:border-[#D4CBBC] hover:text-[#1C1917]'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: color }}
                aria-hidden="true"
              />
              <span>{f.medicineName}</span>
              <span className="font-mono-code text-[11px] text-[#8C5A2B]">({f.onHandStock}u)</span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-60 w-full min-w-[460px]"
          role="img"
          aria-label={`14-day depletion forecast for ${activeFacName}`}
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

          {/* X-axis day ticks */}
          {visibleSeries[0]!.series14d.map((p, i) =>
            i % 2 === 0 ? (
              <text
                key={p.day}
                x={xFor(i)}
                y={height - 10}
                textAnchor="middle"
                className="fill-[#57534E] text-[10px] tabular-nums"
              >
                D{p.day}
              </text>
            ) : null,
          )}

          {/* Vertical guide line for selected point */}
          {selectedCallout && (
            <line
              x1={(selectedCallout as { cx: number }).cx}
              y1={padT}
              x2={(selectedCallout as { cx: number }).cx}
              y2={padT + plotH}
              stroke="#8C5A2B"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.7"
            />
          )}

          {/* Lines & Area fills */}
          {visibleSeries.map((series, sIdx) => {
            const color = SERIES_COLORS[sIdx % SERIES_COLORS.length]!;
            const pts = series.series14d;
            const linePath = pts
              .map(
                (p, i) =>
                  `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.projectedOnHand).toFixed(1)}`,
              )
              .join(' ');
            const areaPath = `${linePath} L ${xFor(pts.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

            return (
              <g key={series.medicineId}>
                {!isLayered && <path d={areaPath} fill={color} fillOpacity="0.1" />}
                <path
                  d={linePath}
                  fill="none"
                  stroke={color}
                  strokeWidth={isLayered ? '2' : '2.5'}
                  strokeLinejoin="round"
                />
                {pts.map((p, i) => {
                  const cx = xFor(i);
                  const cy = yFor(p.projectedOnHand);
                  const isZero = p.projectedOnHand <= 0.1;
                  const key = `${series.medicineId}::${p.day}`;
                  const isPointSelected = selectedPointKey === key;

                  return (
                    <g
                      key={key}
                      role="button"
                      tabIndex={0}
                      aria-label={`${series.medicineName} Day ${p.day}: ${formatCount(p.projectedOnHand)} units`}
                      className="cursor-pointer focus:outline-none"
                      onClick={() => setSelectedPointKey(isPointSelected ? null : key)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedPointKey(isPointSelected ? null : key);
                        }
                      }}
                    >
                      <circle cx={cx} cy={cy} r={11} fill="transparent" />
                      {isPointSelected && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={7.5}
                          fill="#FFFFFF"
                          stroke={color}
                          strokeWidth="2"
                        />
                      )}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isPointSelected ? 4.5 : isZero ? 4 : 3}
                        fill={isZero ? '#dc2626' : color}
                      />
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Selected point count callout */}
          {selectedCallout &&
            (() => {
              const c = selectedCallout as {
                cx: number;
                cy: number;
                day: number;
                count: number;
                medicineName: string;
                color: string;
              };
              const labelText = `D${c.day} · ${c.medicineName}: ${formatCount(c.count)} units`;
              const boxW = Math.max(120, labelText.length * 6.5 + 18);
              const boxH = 24;
              const boxX = Math.max(padL, Math.min(width - padR - boxW, c.cx - boxW / 2));
              const boxY = c.cy - boxH - 12 < 4 ? c.cy + 12 : c.cy - boxH - 12;

              return (
                <g className="pointer-events-none">
                  <rect
                    x={boxX}
                    y={boxY}
                    width={boxW}
                    height={boxH}
                    rx={6}
                    fill="#1C1917"
                    stroke={c.color}
                    strokeWidth="1.2"
                  />
                  <text
                    x={boxX + boxW / 2}
                    y={boxY + 15.5}
                    textAnchor="middle"
                    className="fill-white text-[11px] font-semibold tabular-nums"
                  >
                    {labelText}
                  </text>
                </g>
              );
            })()}
        </svg>
      </div>
    </section>
  );
}
