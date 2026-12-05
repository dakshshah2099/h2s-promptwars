import { useState } from 'react';
import type {
  Facility,
  FacilityMedicineForecast,
  InTransitShipment,
  TransferProposal,
  TransportRoute,
} from '../engine/types.js';

interface NetworkFlowMapProps {
  facilities: Facility[];
  routes: TransportRoute[];
  forecasts: FacilityMedicineForecast[];
  proposals: TransferProposal[];
  inTransit: InTransitShipment[];
}

export function NetworkFlowMap({
  facilities,
  routes,
  forecasts,
  proposals,
  inTransit,
}: NetworkFlowMapProps) {
  const [selectedId, setSelectedId] = useState<string>(facilities[0]?.id ?? '');

  if (facilities.length === 0) return null;

  const width = 560;
  const height = 270;
  const cx = 210;
  const cy = 135;
  const radius = facilities.length <= 3 ? 95 : 105;

  const coords = new Map<string, { x: number; y: number }>();
  facilities.forEach((f, idx) => {
    const angle = (idx / facilities.length) * Math.PI * 2 - Math.PI / 2;
    coords.set(f.id, {
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius,
    });
  });

  function getFacilityStatus(facId: string): 'CRITICAL' | 'WARNING' | 'HEALTHY' {
    const facForecasts = forecasts.filter((f) => f.facilityId === facId);
    if (facForecasts.some((f) => f.riskLevel === 'CRITICAL')) return 'CRITICAL';
    if (facForecasts.some((f) => f.riskLevel === 'WARNING')) return 'WARNING';
    return 'HEALTHY';
  }

  const ringColor = {
    CRITICAL: '#dc2626',
    WARNING: '#d97706',
    HEALTHY: '#059669',
  };

  const activeFacility = facilities.find((f) => f.id === selectedId) ?? facilities[0]!;
  const facForecasts = forecasts.filter((f) => f.facilityId === activeFacility.id);
  const outbound = proposals.filter((p) => p.fromFacilityId === activeFacility.id);
  const inbound = proposals.filter((p) => p.toFacilityId === activeFacility.id);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">
          Network Redistribution Flow Map
        </h2>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-full bg-blue-600" aria-hidden="true" />
            Proposed Transfer
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-full bg-emerald-600" aria-hidden="true" />
            In-Transit
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-full bg-red-600" aria-hidden="true" />
            Disrupted Route
          </span>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50/50 p-2">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-64 w-full min-w-[420px]"
            role="img"
            aria-label="Interactive facility redistribution network map"
          >
            <defs>
              <marker
                id="arrow-proposal"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563eb" />
              </marker>
              <marker
                id="arrow-transit"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
              </marker>
            </defs>

            {/* Base routes */}
            {routes.map((r) => {
              const from = coords.get(r.fromFacilityId);
              const to = coords.get(r.toFacilityId);
              if (!from || !to) return null;
              return (
                <line
                  key={`${r.fromFacilityId}-${r.toFacilityId}`}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  stroke={r.disrupted ? '#dc2626' : '#cbd5e1'}
                  strokeWidth={r.disrupted ? 1.5 : 1}
                  strokeDasharray={r.disrupted ? '4 4' : undefined}
                />
              );
            })}

            {/* Proposed transfers */}
            {proposals.map((p, i) => {
              const from = coords.get(p.fromFacilityId);
              const to = coords.get(p.toFacilityId);
              if (!from || !to) return null;
              const mx = (from.x + to.x) / 2 + (i % 2 === 0 ? -10 : 10);
              const my = (from.y + to.y) / 2 - 12;
              return (
                <g key={p.id}>
                  <path
                    d={`M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="2.2"
                    markerEnd="url(#arrow-proposal)"
                  />
                  <text
                    x={mx}
                    y={my - 3}
                    textAnchor="middle"
                    className="fill-blue-700 text-[10px] font-semibold tabular-nums"
                  >
                    {p.quantity}u {p.medicineName.replace('Medicine ', '')}
                  </text>
                </g>
              );
            })}

            {/* In-Transit shipments */}
            {inTransit.map((s) => {
              const from = coords.get(s.fromFacilityId);
              const to = coords.get(s.toFacilityId);
              if (!from || !to) return null;
              const mx = (from.x + to.x) / 2;
              const my = (from.y + to.y) / 2 + 14;
              return (
                <path
                  key={s.id}
                  d={`M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`}
                  fill="none"
                  stroke="#059669"
                  strokeWidth="2.2"
                  strokeDasharray="5 3"
                  markerEnd="url(#arrow-transit)"
                />
              );
            })}

            {/* Facility nodes */}
            {facilities.map((f) => {
              const pos = coords.get(f.id);
              if (!pos) return null;
              const status = getFacilityStatus(f.id);
              const isSelected = f.id === activeFacility.id;
              return (
                <g
                  key={f.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${f.name}`}
                  onClick={() => setSelectedId(f.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(f.id);
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={isSelected ? 23 : 19}
                    fill="#ffffff"
                    stroke={ringColor[status]}
                    strokeWidth={isSelected ? 3.5 : 2.5}
                  />
                  <text
                    x={pos.x}
                    y={pos.y + 4}
                    textAnchor="middle"
                    className="fill-slate-900 text-[10px] font-semibold"
                  >
                    {f.name.split(' ')[0]} {f.name.split(' ')[1] ?? ''}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">{activeFacility.name}</h3>
            <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
              {activeFacility.type}
            </span>
          </div>
          <p className="mt-1 text-slate-600">
            Region: {activeFacility.region} · Cold Chain:{' '}
            {activeFacility.coldChainEnabled ? 'Enabled' : 'Standard'}
          </p>

          <div className="mt-3 space-y-1.5 tabular-nums">
            {facForecasts.map((f) => (
              <div
                key={f.medicineId}
                className="flex items-center justify-between rounded border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <span className="font-medium text-slate-800">{f.medicineName}</span>
                <span className="text-slate-700">
                  {f.onHandStock}u · {f.daysOfSupply}d ({f.riskLevel})
                </span>
              </div>
            ))}
          </div>

          <div className="mt-3 border-t border-slate-200 pt-2.5 text-slate-700 tabular-nums">
            <p>
              Outbound Proposals: <strong>{outbound.length}</strong> · Inbound Proposals:{' '}
              <strong>{inbound.length}</strong>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
