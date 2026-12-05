import { useEffect, useRef, useState } from 'react';
import { Crosshair, Minus, Plus } from 'lucide-react';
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
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const svgRef = useRef<SVGSVGElement>(null);
  const dragState = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom((z) => Math.min(2.4, Math.max(0.75, Number((z + delta).toFixed(2)))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  if (facilities.length === 0) return null;

  const width = 580;
  const height = 285;
  const cx = 275;
  const cy = 142;
  const radius = facilities.length <= 3 ? 95 : 112;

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
    HEALTHY: '#15803d',
  };

  function clampZoom(next: number): number {
    return Math.min(2.4, Math.max(0.75, Number(next.toFixed(2))));
  }

  function resetView() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  function focusFacility(facId: string) {
    setSelectedId(facId);
    setSelectedProposalId(null);
    const pos = coords.get(facId);
    if (pos) {
      setPan({ x: cx - pos.x, y: cy - pos.y });
    }
  }

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    dragState.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
    setIsDragging(true);
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!dragState.current.active) return;
    const dx = e.clientX - dragState.current.startX;
    const dy = e.clientY - dragState.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      dragState.current.moved = true;
    }
    setPan({
      x: dragState.current.origX + dx / zoom,
      y: dragState.current.origY + dy / zoom,
    });
  }

  function handlePointerUp() {
    dragState.current.active = false;
    setIsDragging(false);
  }

  const activeFacility = facilities.find((f) => f.id === selectedId) ?? facilities[0]!;
  const facForecasts = forecasts.filter((f) => f.facilityId === activeFacility.id);
  const outbound = proposals.filter((p) => p.fromFacilityId === activeFacility.id);
  const inbound = proposals.filter((p) => p.toFacilityId === activeFacility.id);
  const activeProposal = selectedProposalId
    ? proposals.find((p) => p.id === selectedProposalId) ?? null
    : null;

  return (
    <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DFD3] pb-3.5">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
            Orienteering Facility &amp; Course Map
          </h2>
          <p className="text-[11px] text-[#57534E]">
            Drag to pan, scroll or use controls to zoom, click any control node or course leg to
            inspect
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] font-medium text-[#57534E]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-[#7B2CBF]" aria-hidden="true" />
            Course Leg (Proposed)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-0.5 w-4 border-b-2 border-dashed border-[#15803D]"
              aria-hidden="true"
            />
            In-Transit
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-0.5 w-4 border-b-2 border-dashed border-[#DC2626]"
              aria-hidden="true"
            />
            Disrupted Route
          </span>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="relative overflow-hidden overscroll-contain rounded-lg border border-[#E5DFD3] bg-[#FBFBF9]">
          {/* Map zoom & recenter controls */}
          <div className="absolute left-3 top-3 z-10 flex flex-col overflow-hidden rounded-lg border border-[#D4CBBC] bg-white">
            <button
              type="button"
              aria-label="Zoom in map"
              onClick={() => setZoom((z) => clampZoom(z + 0.25))}
              className="border-b border-[#E5DFD3] p-1.5 text-[#1C1917] hover:bg-[#F4F1EA]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Zoom out map"
              onClick={() => setZoom((z) => clampZoom(z - 0.25))}
              className="border-b border-[#E5DFD3] p-1.5 text-[#1C1917] hover:bg-[#F4F1EA]"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Reset map view"
              onClick={resetView}
              className="p-1.5 text-[#7B2CBF] hover:bg-[#F5EEFC]"
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="pointer-events-none absolute bottom-2.5 left-3 z-10 rounded border border-[#E5DFD3] bg-white/90 px-2 py-0.5 font-mono-code text-[10px] font-semibold text-[#8C5A2B] tabular-nums">
            {Math.round(zoom * 100)}%
          </div>

          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            style={{ touchAction: 'none' }}
            className={`h-72 w-full select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
            role="img"
            aria-label="Interactive facility redistribution course map"
          >
            <defs>
              <marker
                id="arrow-course"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#7B2CBF" />
              </marker>
              <marker
                id="arrow-transit"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#15803D" />
              </marker>
            </defs>

            <g
              transform={`translate(${cx} ${cy}) scale(${zoom}) translate(${-cx + pan.x} ${-cy + pan.y})`}
            >
              {/* Whisper-quiet topographic contour rings & construction gridlines */}
              {[65, 115, 165, 220, 280].map((r) => (
                <ellipse
                  key={r}
                  cx={cx + 28}
                  cy={cy - 10}
                  rx={r * 1.35}
                  ry={r * 0.72}
                  fill="none"
                  stroke="#EAE4D8"
                  strokeWidth="1"
                />
              ))}
              {[-60, 60, 180, 300, 420, 540].map((x) => (
                <line
                  key={x}
                  x1={x}
                  y1={-200}
                  x2={x}
                  y2={height + 200}
                  stroke="#F1EDE4"
                  strokeWidth="1"
                />
              ))}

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
                    stroke={r.disrupted ? '#dc2626' : '#d4cbbc'}
                    strokeWidth={r.disrupted ? 1.8 : 1}
                    strokeDasharray={r.disrupted ? '4 4' : undefined}
                  />
                );
              })}

              {/* Course-Purple proposed transfer legs */}
              {proposals.map((p, i) => {
                const from = coords.get(p.fromFacilityId);
                const to = coords.get(p.toFacilityId);
                if (!from || !to) return null;
                const dx = to.x - from.x;
                const dy = to.y - from.y;
                const len = Math.max(1, Math.hypot(dx, dy));
                const nx = -dy / len;
                const ny = dx / len;
                const offset = (i % 2 === 0 ? 1 : -1) * (24 + Math.floor(i / 2) * 14);
                const mx = (from.x + to.x) / 2 + nx * offset;
                const my = (from.y + to.y) / 2 + ny * offset;
                const isRelated =
                  selectedProposalId === p.id ||
                  (!selectedProposalId &&
                    (p.fromFacilityId === activeFacility.id ||
                      p.toFacilityId === activeFacility.id));
                return (
                  <g
                    key={p.id}
                    opacity={isRelated ? 1 : 0.45}
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect transfer ${p.quantity}u ${p.medicineName} from ${p.fromFacilityName} to ${p.toFacilityName}`}
                    onClick={() => {
                      if (!dragState.current.moved) setSelectedProposalId(p.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedProposalId(p.id);
                      }
                    }}
                    className="cursor-pointer outline-none"
                  >
                    <path
                      d={`M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`}
                      fill="none"
                      stroke="#7B2CBF"
                      strokeWidth={isRelated ? '2.6' : '1.8'}
                      markerEnd="url(#arrow-course)"
                    />
                    <rect
                      x={mx - 26}
                      y={my - 9}
                      width="52"
                      height="17"
                      rx="8.5"
                      fill={selectedProposalId === p.id ? '#7B2CBF' : '#F5EEFC'}
                      stroke="#7B2CBF"
                      strokeWidth="1"
                    />
                    <text
                      x={mx}
                      y={my + 2.5}
                      textAnchor="middle"
                      className={`text-[9.5px] font-bold tabular-nums ${
                        selectedProposalId === p.id ? 'fill-white' : 'fill-[#6B21A8]'
                      }`}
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
                const my = (from.y + to.y) / 2 + 16;
                return (
                  <path
                    key={s.id}
                    d={`M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`}
                    fill="none"
                    stroke="#15803D"
                    strokeWidth="2.4"
                    strokeDasharray="5 3"
                    markerEnd="url(#arrow-transit)"
                  />
                );
              })}

              {/* Control-circle Facility nodes */}
              {facilities.map((f, idx) => {
                const pos = coords.get(f.id);
                if (!pos) return null;
                const status = getFacilityStatus(f.id);
                const isSelected = !selectedProposalId && f.id === activeFacility.id;
                return (
                  <g
                    key={f.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect ${f.name}`}
                    onClick={() => {
                      if (!dragState.current.moved) {
                        setSelectedId(f.id);
                        setSelectedProposalId(null);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        focusFacility(f.id);
                      }
                    }}
                    className="cursor-pointer outline-none"
                  >
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={isSelected ? 25 : 21}
                      fill="#FFFFFF"
                      stroke={ringColor[status]}
                      strokeWidth={isSelected ? 3.5 : 2.5}
                    />
                    <circle cx={pos.x + 17} cy={pos.y - 16} r="8.5" fill="#7B2CBF" />
                    <text
                      x={pos.x + 17}
                      y={pos.y - 12.5}
                      textAnchor="middle"
                      className="fill-white text-[9px] font-bold tabular-nums"
                    >
                      {idx + 1}
                    </text>
                    <text
                      x={pos.x}
                      y={pos.y + 4}
                      textAnchor="middle"
                      className="fill-[#1C1917] text-[10px] font-semibold"
                    >
                      {f.name.split(' ')[0]} {f.name.split(' ')[1] ?? ''}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        <div className="rounded-lg border border-[#E5DFD3] bg-[#F4F1EA] p-4 text-xs">
          {activeProposal ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-[#D4CBBC] pb-2.5">
                <h3 className="text-sm font-bold text-[#7B2CBF]">
                  Course Leg: {activeProposal.medicineName}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedProposalId(null)}
                  className="rounded border border-[#D4CBBC] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#57534E] hover:text-[#1C1917]"
                >
                  Back to Facility
                </button>
              </div>
              <p className="font-semibold text-[#1C1917]">
                {activeProposal.fromFacilityName} → {activeProposal.toFacilityName}
              </p>
              <p className="text-[#57534E]">{activeProposal.reasoning}</p>
              <div className="grid grid-cols-2 gap-2 tabular-nums">
                <div className="rounded border border-[#E5DFD3] bg-white p-2">
                  <span className="text-[#57534E]">Quantity / Batch</span>
                  <p className="font-mono-code font-bold text-[#1C1917]">
                    {activeProposal.quantity}u · {activeProposal.batchId}
                  </p>
                </div>
                <div className="rounded border border-[#E5DFD3] bg-white p-2">
                  <span className="text-[#57534E]">Transit / Cost</span>
                  <p className="font-bold text-[#1C1917]">
                    {activeProposal.transitDays}d · ${activeProposal.transportCost}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-[#D4CBBC] pb-2.5">
                <h3 className="text-sm font-bold text-[#1C1917]">{activeFacility.name}</h3>
                <span className="rounded-full border border-[#D4CBBC] bg-white px-2.5 py-0.5 font-mono-code text-[10px] font-semibold text-[#8C5A2B]">
                  {activeFacility.type}
                </span>
              </div>
              <p className="mt-2 text-[#57534E]">
                Region: {activeFacility.region} · Cold Chain:{' '}
                <strong>{activeFacility.coldChainEnabled ? 'Enabled' : 'Standard'}</strong>
              </p>

              <div className="mt-3 space-y-1.5 tabular-nums">
                {facForecasts.map((f) => (
                  <div
                    key={f.medicineId}
                    className="flex items-center justify-between rounded-md border border-[#E5DFD3] bg-white px-2.5 py-1.5"
                  >
                    <span className="font-semibold text-[#1C1917]">{f.medicineName}</span>
                    <span className="text-[#57534E]">
                      {f.onHandStock}u · {f.daysOfSupply}d{' '}
                      <span
                        className={`ml-1 font-semibold ${
                          f.riskLevel === 'CRITICAL'
                            ? 'text-red-700'
                            : f.riskLevel === 'WARNING'
                              ? 'text-amber-800'
                              : 'text-emerald-700'
                        }`}
                      >
                        ({f.riskLevel})
                      </span>
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-3 border-t border-[#D4CBBC] pt-2.5 text-[#1C1917] tabular-nums">
                <p>
                  Outbound Course Legs: <strong className="text-[#7B2CBF]">{outbound.length}</strong>{' '}
                  · Inbound: <strong className="text-[#7B2CBF]">{inbound.length}</strong>
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
