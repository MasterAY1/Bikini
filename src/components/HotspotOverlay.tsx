import { useRef, useState } from 'react';
import type { ViewSide } from '../data/catalog';
import {
  getHotspotsForView,
  type HotspotScreenPosition,
  type HotspotZoneId,
  type StageHotspotSpec,
} from '../engine/hotspots';

interface HotspotOverlayProps {
  visible: boolean;
  viewSide: ViewSide;
  onHotspotTap: (spec: StageHotspotSpec) => void;
  onHotspotDragStart: (e: React.PointerEvent<HTMLButtonElement>, spec: StageHotspotSpec) => void;
  registerPositionUpdater: (
    updater: ((positions: HotspotScreenPosition[]) => void) | null,
  ) => void;
}

export function HotspotOverlay({
  visible,
  viewSide,
  onHotspotTap,
  onHotspotDragStart,
  registerPositionUpdater,
}: HotspotOverlayProps) {
  const itemRefs = useRef<Partial<Record<HotspotZoneId, HTMLButtonElement | null>>>({});
  const [activeId, setActiveId] = useState<HotspotZoneId | null>(null);
  const [hoveredId, setHoveredId] = useState<HotspotZoneId | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  // Register direct DOM transform updater so 60Hz projection never triggers React re-renders
  const updaterRef = useRef<(positions: HotspotScreenPosition[]) => void>((positions) => {
    for (const pos of positions) {
      const el = itemRefs.current[pos.id];
      if (!el) continue;
      if (!pos.visible) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        continue;
      }
      el.style.opacity = '1';
      el.style.pointerEvents = 'auto';
      el.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  });

  // Wire updater synchronously via ref callback on container mount
  const containerRefCallback = (node: HTMLDivElement | null) => {
    if (node) {
      registerPositionUpdater(updaterRef.current);
    } else {
      registerPositionUpdater(null);
    }
  };

  if (!visible) return null;

  const hotspots = getHotspotsForView(viewSide);

  return (
    <div
      ref={containerRefCallback}
      data-testid="hotspot-overlay"
      className="fixed inset-0 z-10 pointer-events-none overflow-hidden"
      aria-label="Interactive soft-tissue physics hotspots"
    >
      {hotspots.map((spec) => {
        const isActive = activeId === spec.id;
        const isHovered = hoveredId === spec.id;
        const alignRight =
          viewSide === 'back' ? spec.side === 'right' : spec.side === 'left';

        return (
          <button
            key={spec.id}
            ref={(el) => {
              itemRefs.current[spec.id] = el;
            }}
            type="button"
            data-testid={`hotspot-${spec.id}`}
            aria-label={`${spec.label}: ${spec.physicsCue}`}
            onPointerEnter={() => setHoveredId(spec.id)}
            onPointerLeave={() => setHoveredId((prev) => (prev === spec.id ? null : prev))}
            onFocus={() => setHoveredId(spec.id)}
            onBlur={() => setHoveredId((prev) => (prev === spec.id ? null : prev))}
            onPointerDown={(e) => {
              e.stopPropagation();
              dragStartRef.current = { x: e.clientX, y: e.clientY };
              setActiveId(spec.id);
              onHotspotDragStart(e, spec);
            }}
            onClick={(e) => {
              e.stopPropagation();
              const start = dragStartRef.current;
              dragStartRef.current = null;
              const moved =
                start !== null && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8;
              if (!moved) {
                setActiveId(spec.id);
                onHotspotTap(spec);
                window.setTimeout(() => {
                  setActiveId((prev) => (prev === spec.id ? null : prev));
                }, 460);
              } else {
                setActiveId(null);
              }
            }}
            style={{ opacity: 0 }}
            className="group fixed top-0 left-0 flex items-center justify-center w-9 h-9 rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EFE8DF] transition-opacity duration-200"
          >
            {/* Expanding reaction ripple on touch */}
            <span
              aria-hidden="true"
              className={`absolute inset-0 rounded-full border border-[#F5F1EC]/75 transition-all duration-400 pointer-events-none ${
                isActive ? 'scale-[1.75] opacity-0' : 'scale-100 opacity-0'
              }`}
            />

            {/* Crisp luxury hairline studio reticle */}
            <span
              aria-hidden="true"
              className={`relative flex items-center justify-center w-7 h-7 rounded-full border transition-all duration-200 ${
                isActive || isHovered
                  ? 'border-[#F5F1EC] bg-[#14171A]/65 scale-110'
                  : 'border-[#F5F1EC]/65 bg-[#14171A]/35 group-hover:border-[#F5F1EC]'
              }`}
            >
              {/* Subtle horizontal & vertical hairline crosshair ticks */}
              <span className="absolute -left-1 w-1.5 h-px bg-[#F5F1EC]/70" />
              <span className="absolute -right-1 w-1.5 h-px bg-[#F5F1EC]/70" />
              <span className="absolute -top-1 h-1.5 w-px bg-[#F5F1EC]/70" />
              <span className="absolute -bottom-1 h-1.5 w-px bg-[#F5F1EC]/70" />
              {/* Solid ivory center focal point */}
              <span
                className={`w-1.5 h-1.5 rounded-full transition-colors ${
                  isActive ? 'bg-white' : 'bg-[#EFE8DF]'
                }`}
              />
            </span>

            {/* Editorial side callout label */}
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap px-2 py-1 rounded bg-[#14171A]/85 border border-white/15 text-left transition-all duration-150 ${
                alignRight ? 'right-10' : 'left-10'
              } ${
                isHovered || isActive
                  ? 'opacity-100 translate-x-0'
                  : 'opacity-80 hidden sm:block'
              }`}
            >
              <span className="block text-[11px] leading-tight font-medium text-[#F5F1EC]">
                {spec.label}
              </span>
              {(isHovered || isActive) && (
                <span className="block text-[10px] leading-tight text-[#B8B1AD] mt-0.5">
                  {spec.physicsCue}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
