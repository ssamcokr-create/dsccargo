import React, { useState } from 'react';
import { SOP_STEPS, TONNAGE_ORDER, VEHICLE_SPECS } from '../data/standards';
import { LoadingMethod, TonnageClass } from '../types/dispatch';
import { calculateRecommendedTonnage } from '../utils/dispatchEngine';
import { CargoBedVisualizer } from './CargoBedVisualizer';

export const StandardCriteriaView: React.FC = () => {
  const [simPlt, setSimPlt] = useState(2);
  const [simHasJig, setSimHasJig] = useState(true);
  const [simJigL, setSimJigL] = useState(1800);
  const [simJigW, setSimJigW] = useState(1200);
  const [simWeight, setSimWeight] = useState(1050);
  const [simMethod, setSimMethod] = useState<LoadingMethod>('지게차');
  const [previewTonnage, setPreviewTonnage] = useState<TonnageClass>('3.5톤');

  const jigSpec = simHasJig ? `${simJigL}×${simJigW}×1500` : '-';
  const rec = calculateRecommendedTonnage(simPlt, jigSpec, simWeight, simMethod, '', 1);

  return (
    <div className="space-y-8">
      {/* 1. Standard Loading Table */}
      <section className="bg-[#1c1c1f] border border-[#f2efeb]/15 overflow-hidden">
        <div className="px-5 py-4 border-b border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]">
          <h2 className="text-sm font-extrabold tracking-tight">
            1. 차량 톤수별 표준 적재 기준표 (1100×1100 표준 파렛트 및 지그·설비)
          </h2>
        </div>
        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-[#f2efeb]/10">
          {VEHICLE_SPECS.map((spec) => (
            <div
              key={`m-spec-${spec.tonnage}`}
              onClick={() => setPreviewTonnage(spec.tonnage)}
              className={`p-4 space-y-2 text-xs ${
                previewTonnage === spec.tonnage ? 'bg-[#fdba74]/10' : 'bg-[#1c1c1f]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold text-[#f2efeb]">{spec.displayLabel}</span>
                <span className="font-mono-tabular font-bold text-[#fed7aa]">{spec.maxPltLabel}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] text-[#f2efeb]/65 tabular-nums bg-[#111113] border border-[#f2efeb]/15 p-2">
                <div>
                  <span className="block text-[#f2efeb]/50">길이 (mm)</span>
                  <span className="font-mono-tabular font-bold text-[#f2efeb]">{spec.innerLengthLabel}</span>
                </div>
                <div>
                  <span className="block text-[#f2efeb]/50">폭 (mm)</span>
                  <span className="font-mono-tabular font-bold text-[#f2efeb]">{spec.innerWidthLabel}</span>
                </div>
                <div>
                  <span className="block text-[#f2efeb]/50">높이 (mm)</span>
                  <span className="font-mono-tabular font-bold text-[#f2efeb]">{spec.innerHeightLabel}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-[#f2efeb]/65 tabular-nums bg-[#111113] border border-[#f2efeb]/15 p-2">
                <div>
                  <span className="block text-[#f2efeb]/50">배열</span>
                  <span className="font-mono-tabular font-bold text-[#f2efeb]">{spec.arrangement}</span>
                </div>
                <div className="text-right">
                  <span className="block text-[#f2efeb]/50">허용 중량</span>
                  <span className="font-mono-tabular font-bold text-[#f2efeb]">{spec.weightLabel}</span>
                </div>
              </div>
              <div className="text-[#f2efeb] leading-relaxed">
                <span className="font-bold">지그·설비:</span> {spec.jigCriteria}
              </div>
              <div className="text-[#f2efeb]/65 leading-relaxed">
                <span className="font-bold text-[#f2efeb]">차종 원칙:</span> {spec.bodyPrinciple}
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="bg-[#111113] text-[#f2efeb] border-b border-[#f2efeb]/25 font-mono-tabular">
                <th className="py-3 px-4 font-bold text-center whitespace-nowrap">차량 톤수</th>
                <th className="py-3 px-4 font-bold text-center whitespace-nowrap">길이 (mm)</th>
                <th className="py-3 px-4 font-bold text-center whitespace-nowrap">폭 (mm)</th>
                <th className="py-3 px-4 font-bold text-center whitespace-nowrap">높이 (mm)</th>
                <th className="py-3 px-4 font-bold text-center whitespace-nowrap">비고 (PLT 기준)</th>
                <th className="py-3 px-4 font-bold text-center whitespace-nowrap">배열 방식</th>
                <th className="py-3 px-4 font-bold text-center whitespace-nowrap">권장 허용 중량</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">용접지그·설비 적재 기준</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">차종 선택 원칙 (카고 vs 윙바디)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f2efeb]/10">
              {VEHICLE_SPECS.map((spec) => (
                <tr
                  key={spec.tonnage}
                  onClick={() => setPreviewTonnage(spec.tonnage)}
                  className={`cursor-pointer transition-colors ${
                    previewTonnage === spec.tonnage ? 'bg-[#fdba74]/15' : 'hover:bg-[#f2efeb]/[0.04]'
                  }`}
                >
                  <td className="py-3 px-4 text-center font-extrabold text-[#f2efeb] whitespace-nowrap">
                    {spec.displayLabel}
                  </td>
                  <td className="py-3 px-4 text-center font-mono-tabular text-[#f2efeb] whitespace-nowrap">
                    {spec.innerLengthLabel}
                  </td>
                  <td className="py-3 px-4 text-center font-mono-tabular text-[#f2efeb] whitespace-nowrap">
                    {spec.innerWidthLabel}
                  </td>
                  <td className="py-3 px-4 text-center font-mono-tabular font-bold text-[#f2efeb] whitespace-nowrap">
                    {spec.innerHeightLabel}
                  </td>
                  <td className="py-3 px-4 text-center font-mono-tabular font-bold text-[#fed7aa] whitespace-nowrap">
                    {spec.maxPltLabel}
                  </td>
                  <td className="py-3 px-4 text-center font-mono-tabular text-[#f2efeb]/65 whitespace-nowrap">
                    {spec.arrangement}
                  </td>
                  <td className="py-3 px-4 text-center font-mono-tabular text-[#f2efeb]/65 whitespace-nowrap">
                    {spec.weightLabel}
                  </td>
                  <td className="py-3 px-4 text-[#f2efeb]">{spec.jigCriteria}</td>
                  <td className="py-3 px-4 text-[#f2efeb]/65">{spec.bodyPrinciple}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Load Simulator */}
      <section className="bg-[#1c1c1f] border border-[#f2efeb]/15 p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-4 border-b border-[#f2efeb]/15">
          <div>
            <h3 className="text-sm font-extrabold text-[#f2efeb] tracking-tight">
              표준 적재 기준 실시간 시뮬레이터
            </h3>
            <p className="text-xs text-[#f2efeb]/60 mt-0.5">
              요청 전 PLT 수량, 지그 치수, 중량을 입력하여 적정 톤수와 2D 적재함 배치를 미리 확인하세요.
            </p>
          </div>
          <div className="text-xs font-mono-tabular font-bold text-[#f2efeb] bg-[#111113] border border-[#f2efeb]/20 px-3 py-1.5">
            자동 산출 권장:{' '}
            <span className="text-[#111113] bg-[#fdba74] px-1.5 py-0.5 ml-1">
              {rec.recommendedTonnage} ({rec.suggestedBodyType})
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-4">
          <div className="lg:col-span-5 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#f2efeb] mb-1">
                  1100×1100 PLT 수량 (매)
                </label>
                <input
                  type="number"
                  min={0}
                  max={16}
                  value={simPlt}
                  onChange={(e) => setSimPlt(Number(e.target.value))}
                  className="w-full h-9 px-3 text-xs font-mono-tabular text-right border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#f2efeb] mb-1">총 중량 (kg)</label>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={simWeight}
                  onChange={(e) => setSimWeight(Number(e.target.value))}
                  className="w-full h-9 px-3 text-xs font-mono-tabular text-right border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label className="block text-xs font-bold text-[#f2efeb] mb-1">상·하차 방식</label>
                <select
                  value={simMethod}
                  onChange={(e) => setSimMethod(e.target.value as LoadingMethod)}
                  className="w-full h-9 px-2.5 text-xs border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                >
                  <option value="지게차">지게차</option>
                  <option value="호이스트">호이스트</option>
                  <option value="크레인">크레인</option>
                </select>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-[#f2efeb] pt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simHasJig}
                  onChange={(e) => setSimHasJig(e.target.checked)}
                  className="border-[#f2efeb]/30 accent-[#fdba74]"
                />
                용접지그·설비 포함
              </label>
            </div>

            {simHasJig && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#f2efeb] mb-1">지그 길이 (mm)</label>
                  <input
                    type="number"
                    min={500}
                    step={100}
                    value={simJigL}
                    onChange={(e) => setSimJigL(Number(e.target.value))}
                    className="w-full h-9 px-3 text-xs font-mono-tabular text-right border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#f2efeb] mb-1">지그 폭 (mm)</label>
                  <input
                    type="number"
                    min={500}
                    step={50}
                    value={simJigW}
                    onChange={(e) => setSimJigW(Number(e.target.value))}
                    className="w-full h-9 px-3 text-xs font-mono-tabular text-right border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                  />
                </div>
              </div>
            )}

            <div className="bg-[#111113] border border-[#f2efeb]/15 p-3 text-xs text-[#f2efeb] space-y-1">
              <div className="font-bold">판정 사유</div>
              <p>{rec.reason}</p>
              <p className="text-[#f2efeb]/60">{rec.bodyReason}</p>
            </div>

            <div>
              <span className="block text-xs font-bold text-[#f2efeb] mb-1.5">
                시뮬레이션 비교 차량 선택
              </span>
              <div className="flex flex-wrap gap-1.5">
                {TONNAGE_ORDER.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setPreviewTonnage(t)}
                    className={`px-3 py-1.5 text-xs font-mono-tabular font-bold border transition-colors ${
                      previewTonnage === t
                        ? 'bg-[#f2efeb] text-[#111113] border-[#f2efeb]'
                        : 'bg-[#111113] text-[#f2efeb] border-[#f2efeb]/20 hover:border-[#f2efeb]/60'
                    }`}
                  >
                    {t === '5톤' ? '5톤 (표준)' : t}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPreviewTonnage(rec.recommendedTonnage)}
                  className="px-3 py-1.5 text-xs font-mono-tabular font-bold border border-[#fdba74] bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] hover:border-[#fed7aa] transition-colors"
                >
                  권장({rec.recommendedTonnage}) 적용
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <CargoBedVisualizer
              tonnage={previewTonnage}
              pltCount={simPlt}
              jigSpec={jigSpec}
              totalWeightKg={simWeight}
            />
          </div>
        </div>
      </section>

      {/* 2. Dual KakaoTalk & Daily Batch Dispatch SOP */}
      <section className="bg-[#1c1c1f] border border-[#f2efeb]/15 overflow-hidden">
        <div className="px-5 py-4 border-b border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]">
          <h2 className="text-sm font-extrabold tracking-tight">2. 단톡방 이원화 및 일일 일괄 배차 프로세스 (SOP)</h2>
        </div>
        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-[#f2efeb]/10">
          {SOP_STEPS.map((step) => (
            <div key={`m-sop-${step.stepNumber}`} className="p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-[#f2efeb]">{step.title}</span>
                <span className="font-mono-tabular font-bold text-[#fed7aa] whitespace-nowrap">
                  {step.timeWindow}
                </span>
              </div>
              <div className="text-[#f2efeb] font-bold">{step.channelOwner}</div>
              <p className="text-[#f2efeb]/65 leading-relaxed">{step.coreAction}</p>
              <div className="bg-[#111113] border border-[#f2efeb]/15 px-2.5 py-2 text-[#f2efeb] leading-relaxed">
                <span className="font-bold">차단 포인트:</span> {step.blockPoint}
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="bg-[#111113] text-[#f2efeb] border-b border-[#f2efeb]/25 font-mono-tabular">
                <th className="py-3 px-4 font-bold whitespace-nowrap">단계</th>
                <th className="py-3 px-4 font-bold text-center whitespace-nowrap">운영 시간</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">채널 / 담당자</th>
                <th className="py-3 px-4 font-bold">핵심 수행 내용</th>
                <th className="py-3 px-4 font-bold">중복·과다 톤수 차단 포인트</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f2efeb]/10">
              {SOP_STEPS.map((step) => (
                <tr key={step.stepNumber} className="hover:bg-[#f2efeb]/[0.04]">
                  <td className="py-3.5 px-4 font-extrabold text-[#f2efeb] whitespace-nowrap">
                    {step.title}
                  </td>
                  <td className="py-3.5 px-4 text-center font-mono-tabular font-bold text-[#fed7aa] whitespace-nowrap">
                    {step.timeWindow}
                  </td>
                  <td className="py-3.5 px-4 text-[#f2efeb] font-semibold">{step.channelOwner}</td>
                  <td className="py-3.5 px-4 text-[#f2efeb]/65 leading-relaxed">{step.coreAction}</td>
                  <td className="py-3.5 px-4 text-[#f2efeb] leading-relaxed">{step.blockPoint}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
