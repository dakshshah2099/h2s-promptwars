import { useEffect, useMemo, useRef, useState } from 'react';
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

interface CorridorGroup {
  key: string;
  fromFacilityId: string;
  fromFacilityName: string;
  toFacilityId: string;
  toFacilityName: string;
  items: TransferProposal[];
  totalUnits: number;
}

function buildTrimmedArc(
  from: { x: number; y: number },
  to: { x: number; y: number },
  curveOffset: number,
  startTrim = 24,
  endTrim = 27,
): { d: string; labelX: number; labelY: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / dist;
  const uy = dy / dist;
  // Normal perpendicular to directed edge (always curves consistently to the right of travel)
  const nx = -uy;
  const ny = ux;

  const sx = from.x + ux * startTrim + nx * (curveOffset * 0.25);
  const sy = from.y + uy * startTrim + ny * (curveOffset * 0.25);
  const ex = to.x - ux * endTrim + nx * (curveOffset * 0.25);
  const ey = to.y - uy * endTrim + ny * (curveOffset * 0.25);

  const cx = (from.x + to.x) / 2 + nx * curveOffset;
  const cy = (from.y + to.y) / 2 + ny * curveOffset;

  // Quadratic Bezier midpoint at t = 0.5
  const labelX = 0.25 * sx + 0.5 * cx + 0.25 * ex;
  const labelY = 0.25 * sy + 0.5 * cy + 0.25 * ey;

  return {
    d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    labelX,
    labelY,
  };
}

export function NetworkFlowMap({
  facilities,
  routes,
  forecasts,
  proposals,
  inTransit,
}: NetworkFlowMapProps) {
  const [selectedId, setSelectedId] = useState<string>(facilities[0]?.id ?? '');
  const [selectedCorridorKey, setSelectedCorridorKey] = useState<string | null>(null);
  const [focusedOnly, setFocusedOnly] = useState<boolean>(false);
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
  const svgGroupRef = useRef<SVGGElement | null>(null);
  const pendingPanRef = useRef<{ x: number; y: number } | null>(null);
  const rafIdRef = useRef<number | null>(null);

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

  const { coords, width, height, cx, cy, minX, minY, vbW, vbH, fitCx, fitCy } = useMemo(() => {
    const w0 = 720;
    const h0 = Math.max(340, Math.min(460, 260 + facilities.length * 16));
    const padX = 64;
    const padY = 52;
    const cx0 = w0 / 2;
    const cy0 = h0 / 2;

    const map = new Map<string, { x: number; y: number }>();
    if (facilities.length <= 8) {
      const rx = cx0 - padX;
      const ry = cy0 - padY;
      facilities.forEach((f, idx) => {
        const angle = (idx / facilities.length) * Math.PI * 2 - Math.PI / 2;
        map.set(f.id, {
          x: cx0 + Math.cos(angle) * rx,
          y: cy0 + Math.sin(angle) * ry,
        });
      });
    } else {
      const innerCount = Math.ceil(facilities.length * 0.38);
      const outerCount = facilities.length - innerCount;
      facilities.forEach((f, idx) => {
        const isInner = idx < innerCount;
        const ringIdx = isInner ? idx : idx - innerCount;
        const ringTotal = isInner ? innerCount : outerCount;
        const rx = (cx0 - padX) * (isInner ? 0.48 : 1);
        const ry = (cy0 - padY) * (isInner ? 0.48 : 1);
        const angle = (ringIdx / ringTotal) * Math.PI * 2 - Math.PI / 2 + (isInner ? 0.3 : 0);
        map.set(f.id, {
          x: cx0 + Math.cos(angle) * rx,
          y: cy0 + Math.sin(angle) * ry,
        });
      });
    }

    if (map.size === 0) {
      return {
        coords: map,
        width: w0,
        height: h0,
        cx: cx0,
        cy: cy0,
        minX: 0,
        minY: 0,
        vbW: 320,
        vbH: 220,
        fitCx: 160,
        fitCy: 110,
      };
    }
    const allPos = Array.from(map.values());
    const mX = Math.min(...allPos.map((p) => p.x)) - 62;
    const xX = Math.max(...allPos.map((p) => p.x)) + 62;
    const mY = Math.min(...allPos.map((p) => p.y)) - 48;
    const xY = Math.max(...allPos.map((p) => p.y)) + 48;
    const w = Math.max(320, xX - mX);
    const h = Math.max(220, xY - mY);
    return {
      coords: map,
      width: w0,
      height: h0,
      cx: cx0,
      cy: cy0,
      minX: mX,
      minY: mY,
      vbW: w,
      vbH: h,
      fitCx: mX + w / 2,
      fitCy: mY + h / 2,
    };
  }, [facilities]);

  const corridors = useMemo(() => {
    const corridorMap = new Map<string, CorridorGroup>();
    for (const p of proposals) {
      const key = `${p.fromFacilityId}::${p.toFacilityId}`;
      const existing = corridorMap.get(key);
      if (existing) {
        existing.items.push(p);
        existing.totalUnits += p.quantity;
      } else {
        corridorMap.set(key, {
          key,
          fromFacilityId: p.fromFacilityId,
          fromFacilityName: p.fromFacilityName,
          toFacilityId: p.toFacilityId,
          toFacilityName: p.toFacilityName,
          items: [p],
          totalUnits: p.quantity,
        });
      }
    }
    return Array.from(corridorMap.values());
  }, [proposals]);

  const facilityStatusMap = useMemo(() => {
    const map = new Map<string, 'CRITICAL' | 'WARNING' | 'HEALTHY'>();
    for (const f of forecasts) {
      const curr = map.get(f.facilityId);
      if (f.riskLevel === 'CRITICAL') {
        map.set(f.facilityId, 'CRITICAL');
      } else if (f.riskLevel === 'WARNING' && curr !== 'CRITICAL') {
        map.set(f.facilityId, 'WARNING');
      } else if (!curr) {
        map.set(f.facilityId, 'HEALTHY');
      }
    }
    return map;
  }, [forecasts]);

  const baseRoutes = useMemo(() => {
    const renderedBasePairs = new Set<string>();
    return routes.filter((r) => {
      const pair = [r.fromFacilityId, r.toFacilityId].sort().join('::');
      if (renderedBasePairs.has(pair) && !r.disrupted) return false;
      renderedBasePairs.add(pair);
      return true;
    });
  }, [routes]);

  if (facilities.length === 0) return null;

  function getFacilityStatus(facId: string): 'CRITICAL' | 'WARNING' | 'HEALTHY' {
    return facilityStatusMap.get(facId) ?? 'HEALTHY';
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
    setSelectedCorridorKey(null);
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
    pendingPanRef.current = { x: pan.x, y: pan.y };
    setIsDragging(true);
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!dragState.current.active) return;
    const dx = e.clientX - dragState.current.startX;
    const dy = e.clientY - dragState.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      dragState.current.moved = true;
    }
    const nextPan = {
      x: dragState.current.origX + dx / zoom,
      y: dragState.current.origY + dy / zoom,
    };
    pendingPanRef.current = nextPan;
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const p = pendingPanRef.current;
        if (p && svgGroupRef.current) {
          svgGroupRef.current.setAttribute(
            'transform',
            `translate(${fitCx} ${fitCy}) scale(${zoom}) translate(${-fitCx + p.x} ${-fitCy + p.y})`,
          );
        }
      });
    }
  }

  function handlePointerUp() {
    dragState.current.active = false;
    setIsDragging(false);
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (pendingPanRef.current) {
      setPan(pendingPanRef.current);
      pendingPanRef.current = null;
    }
  }

  const activeFacility = facilities.find((f) => f.id === selectedId) ?? facilities[0]!;
  const facForecasts = forecasts.filter((f) => f.facilityId === activeFacility.id);
  const outbound = proposals.filter((p) => p.fromFacilityId === activeFacility.id);
  const inbound = proposals.filter((p) => p.toFacilityId === activeFacility.id);
  const activeCorridor = selectedCorridorKey
    ? corridors.find((c) => c.key === selectedCorridorKey) ?? null
    : null;

  const visibleCorridors = focusedOnly
    ? corridors.filter(
        (c) =>
          c.fromFacilityId === activeFacility.id || c.toFacilityId === activeFacility.id,
      )
    : corridors;

  return (
    <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5DFD3] pb-3.5">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
            Orienteering Facility &amp; Course Map
          </h2>
          <p className="text-[11px] text-[#57534E]">
            Directed course arrows show donor → recipient flow. Drag to pan, scroll to zoom, click
            any node or pill to inspect.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#57534E]">
          <button
            type="button"
            onClick={() => setFocusedOnly((v) => !v)}
            className={`rounded-lg border px-2.5 py-0.5 font-semibold transition-colors ${
              focusedOnly
                ? 'border-[#7B2CBF] bg-[#7B2CBF] text-white'
                : 'border-[#D4CBBC] bg-[#F4F1EA] text-[#1C1917] hover:border-[#7B2CBF]'
            }`}
          >
            {focusedOnly ? 'Focused Facility Legs' : 'All Corridors'}
          </button>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-[#7B2CBF]" aria-hidden="true" />
            Proposed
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
            Disrupted
          </span>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="relative flex min-h-[300px] overflow-hidden overscroll-contain rounded-lg border border-[#E5DFD3] bg-[#FBFBF9]">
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
            viewBox={`${minX.toFixed(1)} ${minY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            style={{ touchAction: 'none' }}
            className={`h-full min-h-[300px] w-full select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
            role="img"
            aria-label="Interactive facility redistribution course map"
          >
            <defs>
              <marker
                id="arrow-course"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 0 1.2 L 10 5 L 0 8.8 z" fill="#7B2CBF" />
              </marker>
              <marker
                id="arrow-transit"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 0 1.2 L 10 5 L 0 8.8 z" fill="#15803D" />
              </marker>
              <pattern id="map-grid" width="72" height="72" patternUnits="userSpaceOnUse">
                <path
                  d="M 72 0 L 0 0 0 72"
                  fill="none"
                  stroke="#EDE7DB"
                  strokeWidth="1"
                />
              </pattern>
            </defs>

            <g
              ref={svgGroupRef}
              transform={`translate(${fitCx} ${fitCy}) scale(${zoom}) translate(${-fitCx + pan.x} ${-fitCy + pan.y})`}
            >
              <rect
                x={-800}
                y={-800}
                width={width + 1600}
                height={height + 1600}
                fill="url(#map-grid)"
              />

              {/* Base routes */}
              {baseRoutes.map((r) => {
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
                    stroke={r.disrupted ? '#dc2626' : '#E2DACB'}
                    strokeWidth={r.disrupted ? 1.8 : 1}
                    strokeDasharray={r.disrupted ? '4 4' : undefined}
                  />
                );
              })}

              {/* Aggregated directed Course-Purple corridors */}
              {visibleCorridors.map((c) => {
                const from = coords.get(c.fromFacilityId);
                const to = coords.get(c.toFacilityId);
                if (!from || !to) return null;

                // Always curve to the right of travel direction so A->B and B->A never collide
                const arc = buildTrimmedArc(from, to, 34);
                const isSelected = selectedCorridorKey === c.key;
                const isRelated =
                  isSelected ||
                  (!selectedCorridorKey &&
                    (c.fromFacilityId === activeFacility.id ||
                      c.toFacilityId === activeFacility.id));

                const pillLabel =
                  c.items.length === 1
                    ? `${c.totalUnits}u ${c.items[0]!.medicineName.replace('Medicine ', '')}`
                    : `${c.items.length} legs · ${c.totalUnits}u`;
                const pillWidth = Math.max(54, pillLabel.length * 6.2 + 12);

                return (
                  <g
                    key={c.key}
                    opacity={isRelated ? 1 : 0.35}
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect corridor ${c.fromFacilityName} to ${c.toFacilityName}: ${pillLabel}`}
                    onClick={() => {
                      if (!dragState.current.moved) setSelectedCorridorKey(c.key);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedCorridorKey(c.key);
                      }
                    }}
                    className="cursor-pointer outline-none"
                  >
                    <path
                      d={arc.d}
                      fill="none"
                      stroke="#7B2CBF"
                      strokeWidth={isRelated ? '2.4' : '1.6'}
                      markerEnd="url(#arrow-course)"
                    />
                    <rect
                      x={arc.labelX - pillWidth / 2}
                      y={arc.labelY - 9}
                      width={pillWidth}
                      height="17"
                      rx="8.5"
                      fill={isSelected ? '#7B2CBF' : '#F5EEFC'}
                      stroke="#7B2CBF"
                      strokeWidth="1"
                    />
                    <text
                      x={arc.labelX}
                      y={arc.labelY + 2.5}
                      textAnchor="middle"
                      className={`text-[9.5px] font-bold tabular-nums ${
                        isSelected ? 'fill-white' : 'fill-[#6B21A8]'
                      }`}
                    >
                      {pillLabel}
                    </text>
                  </g>
                );
              })}

              {/* Directed In-Transit shipments */}
              {inTransit.map((s) => {
                const from = coords.get(s.fromFacilityId);
                const to = coords.get(s.toFacilityId);
                if (!from || !to) return null;
                const arc = buildTrimmedArc(from, to, -26);
                return (
                  <path
                    key={s.id}
                    d={arc.d}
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
                const isSelected = !selectedCorridorKey && f.id === activeFacility.id;
                return (
                  <g
                    key={f.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect ${f.name}`}
                    onClick={() => {
                      if (!dragState.current.moved) {
                        setSelectedId(f.id);
                        setSelectedCorridorKey(null);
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
                      r={isSelected ? 24 : 20}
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
          {activeCorridor ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 border-b border-[#D4CBBC] pb-2">
                <h3 className="text-sm font-bold text-[#7B2CBF]">
                  {activeCorridor.fromFacilityName} → {activeCorridor.toFacilityName}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedCorridorKey(null)}
                  className="rounded border border-[#D4CBBC] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#57534E] hover:text-[#1C1917]"
                >
                  Back
                </button>
              </div>
              <div className="space-y-2">
                {activeCorridor.items.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-md border border-[#E5DFD3] bg-white p-2.5 tabular-nums"
                  >
                    <div className="flex items-center justify-between font-semibold text-[#1C1917]">
                      <span>
                        {item.quantity}u {item.medicineName}
                      </span>
                      <span className="font-mono-code text-[11px] text-[#7B2CBF]">
                        {item.batchId} · {item.transitDays}d
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#57534E]">{item.reasoning}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-[#D4CBBC] pb-2.5">
                <h3 className="text-sm font-bold text-[#1C1917]">{activeFacility.name}</h3>
                <span className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-[#8C5A2B]">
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
