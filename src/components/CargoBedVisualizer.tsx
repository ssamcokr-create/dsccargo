import React from 'react';
import { getSpecForTonnage, parseJigDimensions } from '../utils/dispatchEngine';

interface CargoBedVisualizerProps {
  tonnage: string;
  pltCount: number;
  jigSpec: string;
  jigQty?: number;
  totalWeightKg: number;
  hideStatusSummary?: boolean;
  hideDimensionsSummary?: boolean;
  compact?: boolean;
  topSlot?: React.ReactNode;
}

export const CargoBedVisualizer: React.FC<CargoBedVisualizerProps> = ({
  tonnage,
  pltCount,
  jigSpec,
  jigQty = 1,
  totalWeightKg,
  hideStatusSummary = false,
  hideDimensionsSummary = false,
  compact = false,
  topSlot,
}) => {
  const spec = getSpecForTonnage(tonnage);
  const jig = parseJigDimensions(jigSpec);
  const effectiveJigQty = jig ? Math.max(1, jigQty) : 0;

  // SVG viewport in mm coordinates scaled cleanly to fit container without scrolling
  const bedL = spec.innerLengthMm;
  const bedW = spec.innerWidthMm;
  const labelScale = Math.min(1.3, Math.max(1, bedL / 6200));
  const padX = Math.round(280 * labelScale);
  const padY = Math.round(260 * labelScale);
  const dimFontSize = Math.round(135 * labelScale);
  const cabOffset = Math.round(180 * labelScale);
  const cabWidth = Math.round(150 * labelScale);
  const cabFontSize = Math.round(120 * labelScale);
  const svgW = bedL + padX * 2;
  const svgH = bedW + padY * 2;

  // Compute placement rectangles inside [0..bedL, 0..bedW]
  const margin = bedL >= 7500 ? 20 : 60;
  const pltGap = bedL >= 7500 ? 15 : 50;
  let cursorX = margin;
  const placedJigs: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    label: string;
    overflow: boolean;
  }> = [];
  const placedPlts: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    idx: number;
    overflow: boolean;
  }> = [];

  const hasHeightOverflow = Boolean(jig && jig.height > spec.innerHeightMaxMm);

  if (jig) {
    for (let i = 0; i < effectiveJigQty; i++) {
      const yPos = Math.max(20, (bedW - jig.width) / 2);
      const overflow =
        cursorX + jig.length > bedL ||
        jig.width > bedW ||
        jig.height > spec.innerHeightMaxMm;
      placedJigs.push({
        x: cursorX,
        y: yPos,
        w: jig.length,
        h: jig.width,
        label: `지그 ${i + 1} (${jig.length}×${jig.width}×${jig.height})`,
        overflow,
      });
      cursorX += jig.length + 80;
    }
  }

  const pltSize = 1100;
  const canTwoRows = bedW >= 2250; // 2 * 1100 = 2200mm
  if (pltCount > 0) {
    if (canTwoRows) {
      const rowGap = 60;
      const topY = (bedW - (pltSize * 2 + rowGap)) / 2;
      for (let i = 0; i < pltCount; i++) {
        const col = Math.floor(i / 2);
        const row = i % 2;
        const x = cursorX + col * (pltSize + pltGap);
        const y = topY + row * (pltSize + rowGap);
        const overflow = x + pltSize > bedL;
        placedPlts.push({ x, y, w: pltSize, h: pltSize, idx: i + 1, overflow });
      }
    } else {
      const centerY = (bedW - pltSize) / 2;
      for (let i = 0; i < pltCount; i++) {
        const x = cursorX + i * (pltSize + pltGap);
        const overflow = x + pltSize > bedL || pltSize > bedW;
        placedPlts.push({ x, y: centerY, w: pltSize, h: pltSize, idx: i + 1, overflow });
      }
    }
  }

  const hasDimensionOverflow =
    hasHeightOverflow ||
    placedJigs.some((j) => j.overflow) ||
    placedPlts.some((p) => p.overflow);
  const hasWeightOverflow = totalWeightKg > spec.maxWeightKg;
  const weightPct = Math.min(100, Math.round((totalWeightKg / spec.maxWeightKg) * 100));

  return (
    <div className={`border border-[#f2efeb]/20 bg-[#1c1c1f] ${compact ? 'p-3' : 'p-4'}`}>
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b border-[#f2efeb]/15 ${compact ? 'pb-2' : 'pb-3'}`}>
        <div>
          <h4 className="text-sm font-extrabold text-[#f2efeb] tracking-tight">
            적재함 평면 배치 시뮬레이터 · {spec.displayLabel}
          </h4>
          <p className="text-xs text-[#f2efeb]/60 mt-0.5 tabular-nums font-mono-tabular">
            {spec.maxPltLabel} · 배열 {spec.arrangement} · 허용 {spec.weightLabel}
          </p>
        </div>
        {!hideStatusSummary && (
          <div className="flex items-center gap-3 text-xs tabular-nums font-mono-tabular">
            <span className={hasDimensionOverflow ? 'font-bold text-[#fdba74]' : 'font-bold text-[#f2efeb]'}>
              {hasHeightOverflow
                ? '높이 초과'
                : hasDimensionOverflow
                  ? '규격 초과'
                  : '치수 적재 가능'}
            </span>
            <span className="text-[#f2efeb]/20" aria-hidden="true">|</span>
            <span className={hasWeightOverflow ? 'font-bold text-[#fdba74]' : 'font-medium text-[#f2efeb]/65'}>
              중량 {totalWeightKg.toLocaleString()} / {spec.maxWeightKg.toLocaleString()} kg ({weightPct}%)
            </span>
          </div>
        )}
      </div>

      {/* Optional Top Slot or Inner Dimensions Summary (Length / Width / Height) */}
      {topSlot ? (
        <div className={compact ? 'mt-2' : 'mt-2.5'}>{topSlot}</div>
      ) : !hideDimensionsSummary ? (
        <div className="mt-2.5 grid grid-cols-3 gap-2 border border-[#f2efeb]/15 bg-[#111113] px-3 py-2 text-xs tabular-nums">
          <div>
            <span className="block text-[11px] font-mono-tabular text-[#f2efeb]/55">길이 (mm)</span>
            <span className="font-mono-tabular font-bold text-[#f2efeb]">
              {spec.innerLengthLabel}
            </span>
          </div>
          <div>
            <span className="block text-[11px] font-mono-tabular text-[#f2efeb]/55">폭 (mm)</span>
            <span className="font-mono-tabular font-bold text-[#f2efeb]">
              {spec.innerWidthLabel}
            </span>
          </div>
          <div>
            <span className="block text-[11px] font-mono-tabular text-[#f2efeb]/55">높이 (mm)</span>
            <span
              className={`font-mono-tabular font-bold ${
                hasHeightOverflow ? 'text-[#fdba74]' : 'text-[#f2efeb]'
              }`}
            >
              {spec.innerHeightLabel}
            </span>
          </div>
        </div>
      ) : null}

      {/* Top-down SVG Cargo Bed */}
      <div
        className={`border border-[#f2efeb]/15 bg-[#111113] overflow-hidden ${
          compact ? 'mt-2 px-1.5 py-2' : 'mt-3 p-2'
        }`}
      >
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          preserveAspectRatio="xMidYMid meet"
          className={`w-full h-auto block ${compact ? 'max-h-[192px]' : 'max-h-[210px]'}`}
          role="img"
          aria-label={`${spec.displayLabel} 적재함 평면 배치도`}
        >
          {/* Cab direction indicator on left */}
          <rect
            x={padX - cabOffset}
            y={padY + 120}
            width={cabWidth}
            height={bedW - 240}
            rx={20}
            fill="#26262a"
            stroke="#f2efeb"
            strokeWidth={14}
          />
          <text
            x={padX - cabOffset + cabWidth / 2}
            y={padY + bedW / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={cabFontSize}
            fontWeight={700}
            fill="#f2efeb"
            transform={`rotate(-90 ${padX - cabOffset + cabWidth / 2} ${padY + bedW / 2})`}
          >
            운전석
          </text>

          {/* Truck Bed Outline */}
          <rect
            x={padX}
            y={padY}
            width={bedL}
            height={bedW}
            fill="#161618"
            stroke={hasDimensionOverflow ? '#fdba74' : '#f2efeb'}
            strokeWidth={22}
          />

          {/* Centerline */}
          <line
            x1={padX}
            y1={padY + bedW / 2}
            x2={padX + bedL}
            y2={padY + bedW / 2}
            stroke="rgba(242, 239, 235, 0.22)"
            strokeWidth={10}
            strokeDasharray="60 60"
          />

          {/* Dimension labels */}
          <text
            x={padX + bedL / 2}
            y={padY - Math.round(70 * labelScale)}
            textAnchor="middle"
            fontSize={dimFontSize}
            fontFamily="JetBrains Mono, monospace"
            fill="rgba(242, 239, 235, 0.65)"
          >
            길이(L) {spec.innerLengthLabel} mm
          </text>
          <text
            x={padX + bedL + Math.round(115 * labelScale)}
            y={padY + bedW / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={dimFontSize}
            fontFamily="JetBrains Mono, monospace"
            fill="rgba(242, 239, 235, 0.65)"
            transform={`rotate(90 ${padX + bedL + Math.round(115 * labelScale)} ${padY + bedW / 2})`}
          >
            폭(W) {spec.innerWidthLabel} mm
          </text>
          <text
            x={padX + bedL / 2}
            y={padY + bedW + Math.round(175 * labelScale)}
            textAnchor="middle"
            fontSize={dimFontSize}
            fontFamily="JetBrains Mono, monospace"
            fill={hasHeightOverflow ? '#fdba74' : '#f2efeb'}
          >
            높이(H) {spec.innerHeightLabel} mm
          </text>

          {/* Placed Jigs */}
          {placedJigs.map((j, idx) => (
            <g key={`jig-${idx}`}>
              <rect
                x={padX + j.x}
                y={padY + j.y}
                width={j.w}
                height={j.h}
                rx={12}
                fill={j.overflow ? 'rgba(253, 186, 116, 0.22)' : 'rgba(245, 158, 11, 0.22)'}
                stroke={j.overflow ? '#fdba74' : '#f59e0b'}
                strokeWidth={18}
              />
              <text
                x={padX + j.x + j.w / 2}
                y={padY + j.y + j.h / 2}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={120}
                fontWeight={700}
                fill={j.overflow ? '#fed7aa' : '#fcd34d'}
              >
                {j.label}
              </text>
            </g>
          ))}

          {/* Placed 1100x1100 PLTs */}
          {placedPlts.map((p) => (
            <g key={`plt-${p.idx}`}>
              <rect
                x={padX + p.x}
                y={padY + p.y}
                width={p.w}
                height={p.h}
                rx={8}
                fill={p.overflow ? 'rgba(253, 186, 116, 0.22)' : 'rgba(242, 239, 235, 0.12)'}
                stroke={p.overflow ? '#fdba74' : '#f2efeb'}
                strokeWidth={16}
              />
              <text
                x={padX + p.x + p.w / 2}
                y={padY + p.y + p.h / 2 - 60}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={130}
                fontWeight={800}
                fill={p.overflow ? '#fed7aa' : '#f2efeb'}
              >
                PLT {p.idx}
              </text>
              <text
                x={padX + p.x + p.w / 2}
                y={padY + p.y + p.h / 2 + 100}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={100}
                fontFamily="JetBrains Mono, monospace"
                fill={p.overflow ? '#fed7aa' : 'rgba(242, 239, 235, 0.65)'}
              >
                1100×1100
              </text>
            </g>
          ))}
        </svg>
      </div>

      {/* Weight Load Progress Bar */}
      <div className={compact ? 'mt-2' : 'mt-3'}>
        <div className="h-2 w-full bg-[#111113] border border-[#f2efeb]/10 overflow-hidden">
          <div
            className={`h-full transition-all duration-200 ${
              hasWeightOverflow ? 'bg-[#fdba74]' : weightPct > 85 ? 'bg-amber-400' : 'bg-[#f2efeb]'
            }`}
            style={{ width: `${weightPct}%` }}
          />
        </div>
      </div>
    </div>
  );
};
