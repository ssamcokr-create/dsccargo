import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  Edit3,
  MessageSquare,
  Search,
  Trash2,
} from 'lucide-react';
import { TONNAGE_ORDER } from '../data/standards';
import { DispatchEntry, DispatchStatus, OverlapAnalysis } from '../types/dispatch';
import {
  formatDispatchMonthLabel,
  formatShortTonnage,
  resolveTonnageClass,
  validateDispatchRequest,
} from '../utils/dispatchEngine';

interface DispatchLedgerTableProps {
  entries: DispatchEntry[];
  overlapMap: Record<string, OverlapAnalysis>;
  notesLabel?: string;
  itemNameLabel?: string;
  categoryOptions?: string[];
  onEdit: (entry: DispatchEntry) => void;
  onDelete: (id: string) => void;
  onUpdateConfirmedTonnage: (id: string, confirmed: string, noteAppend?: string) => void;
  onUpdateDispatchStatus: (id: string, status: DispatchStatus) => void;
  onConsolidate?: (id: string, anchorEntry: DispatchEntry, combinedNote: string) => void;
  onOpenKakaoCopy: (entry: DispatchEntry) => void;
}

type FilterMode = 'all' | 'action_needed' | 'consolidated' | 'normal';

const DISPATCH_STATUS_BUTTONS: Array<{
  value: Exclude<DispatchStatus, ''>;
  activeClass: string;
  idleClass: string;
}> = [
  {
    value: '배차대기',
    activeClass: 'bg-amber-500 text-white border-amber-500 font-semibold',
    idleClass: 'bg-white text-slate-600 border-slate-200 hover:border-amber-300 hover:text-amber-700 hover:bg-amber-50',
  },
  {
    value: '배차완료',
    activeClass: 'bg-emerald-600 text-white border-emerald-600 font-semibold',
    idleClass: 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300 hover:text-emerald-700 hover:bg-emerald-50',
  },
  {
    value: '배차취소',
    activeClass: 'bg-red-600 text-white border-red-600 font-semibold',
    idleClass: 'bg-white text-slate-600 border-slate-200 hover:border-red-300 hover:text-red-700 hover:bg-red-50',
  },
];

export const DispatchLedgerTable: React.FC<DispatchLedgerTableProps> = ({
  entries,
  overlapMap,
  notesLabel = '비고(절감사유/특이사항)',
  itemNameLabel = '사용내역(품명)',
  categoryOptions = ['부품', '용접지그', '용접부스', '조립설비', '기타'],
  onEdit,
  onDelete,
  onUpdateConfirmedTonnage,
  onUpdateDispatchStatus,
  onOpenKakaoCopy,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [originFilter, setOriginFilter] = useState('');
  const [destinationFilter, setDestinationFilter] = useState('');
  const [itemNameFilter, setItemNameFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('전체');
  const [statusFilter, setStatusFilter] = useState<FilterMode>('all');

  const enriched = useMemo(() => {
    return entries.map((entry) => {
      const { recommendation, issues } = validateDispatchRequest(entry);
      const overlap = overlapMap[entry.id] || { status: '정상', candidates: [] };
      const resolvedReq = resolveTonnageClass(entry.requestedTonnage);
      const reqIdx = resolvedReq ? TONNAGE_ORDER.indexOf(resolvedReq) : -1;
      const recIdx = TONNAGE_ORDER.indexOf(recommendation.recommendedTonnage);
      const isOverRequested = reqIdx !== -1 && reqIdx > recIdx && !entry.confirmedTonnage.startsWith('합차');
      const needsReview =
        entry.confirmedTonnage === '검증대기' ||
        overlap.status === '합차권장' ||
        overlap.status === '중복주의' ||
        issues.some((i) => i.level === 'error');

      return {
        entry,
        recommendation,
        issues,
        overlap,
        isOverRequested,
        needsReview,
      };
    });
  }, [entries, overlapMap]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const oq = originFilter.trim().toLowerCase();
    const dq = destinationFilter.trim().toLowerCase();
    const iq = itemNameFilter.trim().toLowerCase();

    return enriched.filter(({ entry, overlap, needsReview }) => {
      if (categoryFilter !== '전체' && entry.itemCategory !== categoryFilter) {
        return false;
      }
      if (statusFilter === 'action_needed' && !needsReview) return false;
      if (statusFilter === 'consolidated' && !entry.confirmedTonnage.startsWith('합차')) return false;
      if (statusFilter === 'normal' && (needsReview || entry.confirmedTonnage.startsWith('합차'))) {
        return false;
      }
      if (oq && !entry.origin.toLowerCase().includes(oq)) return false;
      if (dq && !entry.destination.toLowerCase().includes(dq)) return false;
      if (iq && !entry.itemName.toLowerCase().includes(iq)) return false;
      if (!q) return true;
      const haystack = [
        entry.requester,
        entry.contact || '',
        entry.itemName,
        entry.origin,
        entry.originAddress || '',
        entry.originManager || '',
        entry.originPhone || '',
        entry.waypoints,
        entry.waypointsAddress || '',
        entry.waypointsPhone || '',
        entry.waypointsManager || '',
        entry.destination,
        entry.destinationAddress || '',
        entry.destinationPhone || '',
        entry.destinationManager || '',
        entry.notes,
        entry.dispatchStatus || '',
        entry.loadingDate,
        entry.confirmedTonnage,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [
    enriched,
    searchQuery,
    originFilter,
    destinationFilter,
    itemNameFilter,
    categoryFilter,
    statusFilter,
  ]);

  return (
    <div className="space-y-4">
      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-lg px-3.5 sm:px-4 py-3 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto max-w-full">
              {(
                [
                  { id: 'all', label: `전체 (${entries.length})` },
                  {
                    id: 'action_needed',
                    label: `검증·합차 필요 (${enriched.filter((x) => x.needsReview).length})`,
                  },
                  {
                    id: 'consolidated',
                    label: `합차완료 (${enriched.filter((x) => x.entry.confirmedTonnage.startsWith('합차')).length})`,
                  },
                  {
                    id: 'normal',
                    label: `정상 확정`,
                  },
                ] as Array<{ id: FilterMode; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="품목구분 필터"
              className="h-9 sm:h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            >
              <option value="전체">품목구분: 전체</option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="전체 통합 검색 (요청자, 경유지, 비고...)"
              className="w-full h-9 pl-9 pr-3 text-xs rounded-md border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>
        </div>

        {/* Instant Filter Inputs: 상차지 / 하차지 / 품목명 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-12 gap-2 pt-2.5 border-t border-slate-100">
          <div className="lg:col-span-3 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value)}
              aria-label="상차지 즉시 필터"
              placeholder="상차지(출발지) 검색..."
              className="w-full h-8 pl-8 pr-2.5 text-xs rounded-md border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>
          <div className="lg:col-span-3 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={destinationFilter}
              onChange={(e) => setDestinationFilter(e.target.value)}
              aria-label="하차지 즉시 필터"
              placeholder="하차지(도착지) 검색..."
              className="w-full h-8 pl-8 pr-2.5 text-xs rounded-md border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>
          <div className="lg:col-span-5 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={itemNameFilter}
              onChange={(e) => setItemNameFilter(e.target.value)}
              aria-label="품목명 즉시 필터"
              placeholder="품목명(사용내역) 검색..."
              className="w-full h-8 pl-8 pr-2.5 text-xs rounded-md border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
          </div>
          <div className="lg:col-span-1 flex items-center justify-end">
            {(originFilter || destinationFilter || itemNameFilter || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setOriginFilter('');
                  setDestinationFilter('');
                  setItemNameFilter('');
                  setSearchQuery('');
                }}
                className="w-full h-8 px-2.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                초기화
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Stacked Ledger Cards (< md) */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg py-10 px-4 text-center text-xs text-slate-500">
            조건에 해당하는 배차 내역이 없습니다. 검색어나 필터를 초기화해 보세요.
          </div>
        ) : (
          filtered.map(({ entry, recommendation, issues, overlap, isOverRequested }) => {
            const reqShort = formatShortTonnage(entry.requestedTonnage, entry.requestedBodyType);
            const recShort = formatShortTonnage(
              recommendation.recommendedTonnage,
              recommendation.suggestedBodyType
            );
            const isConsolidated = entry.confirmedTonnage.startsWith('합차');
            const hasError = issues.some((i) => i.level === 'error');

            const overlapTextStyle =
              overlap.status === '중복주의'
                ? 'bg-red-50 text-red-700 border-red-200'
                : overlap.status === '합차권장'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : overlap.status === '합차완료'
                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200';

            return (
              <div
                key={`mobile-${entry.id}`}
                className="bg-white border border-slate-200 rounded-lg overflow-hidden transition-colors"
              >
                {/* Card Top Header */}
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#1e3a8a] text-white">
                  <div className="flex items-center gap-2 text-xs font-mono-tabular min-w-0">
                    <span className="font-bold">
                      {formatDispatchMonthLabel(entry)} · NO.{entry.no}
                    </span>
                    <span className="text-blue-200" aria-hidden="true">·</span>
                    <span className="font-semibold whitespace-nowrap">상차 {entry.loadingDate}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded border whitespace-nowrap shrink-0 ${overlapTextStyle}`}
                  >
                    {overlap.status}
                  </span>
                </div>

                {/* Card Body */}
                <div className="p-3.5 space-y-3 text-xs">
                  {/* Mobile Dispatch Status Toggle */}
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {DISPATCH_STATUS_BUTTONS.map((btn) => {
                      const active = (entry.dispatchStatus || '') === btn.value;
                      return (
                        <button
                          key={btn.value}
                          type="button"
                          onClick={() =>
                            onUpdateDispatchStatus(entry.id, active ? '' : btn.value)
                          }
                          className={`px-2 py-1 text-[11px] rounded border transition-colors ${
                            active ? btn.activeClass : btn.idleClass
                          }`}
                        >
                          {btn.value}
                        </button>
                      );
                    })}
                  </div>

                  {/* Requester & Item */}
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="font-medium text-slate-800">
                        {entry.requester}
                        {entry.contact ? ` (${entry.contact})` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.itemCategory}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">요청 {entry.requestDate}</span>
                    </div>
                    <div className="mt-1 text-sm font-bold text-slate-900 leading-snug">
                      {entry.itemName}
                    </div>
                  </div>

                  {/* Route Line */}
                  <div className="bg-slate-50 border border-slate-200/80 rounded px-3 py-2 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900">{entry.origin}</span>
                      <span className="text-slate-400">→</span>
                      {entry.waypoints && entry.waypoints !== '-' && (
                        <>
                          <span className="text-slate-600">(경유: {entry.waypoints})</span>
                          <span className="text-slate-400">→</span>
                        </>
                      )}
                      <span className="font-semibold text-slate-900">{entry.destination}</span>
                    </div>
                    {(entry.originAddress ||
                      entry.originManager ||
                      entry.originPhone ||
                      entry.waypointsAddress ||
                      entry.waypointsPhone ||
                      entry.waypointsManager ||
                      entry.destinationAddress ||
                      entry.destinationPhone ||
                      entry.destinationManager) && (
                      <div className="text-[11px] text-slate-500 space-y-0.5 pt-1 border-t border-slate-200/70">
                        {(entry.originAddress || entry.originManager || entry.originPhone) && (
                          <div>
                            출발: {[entry.originManager, entry.originAddress, entry.originPhone].filter(Boolean).join(' / ')}
                          </div>
                        )}
                        {(entry.waypointsAddress || entry.waypointsPhone || entry.waypointsManager) && (
                          <div>
                            경유:{' '}
                            {[
                              entry.waypointsManager
                                ?.split(' | ')
                                .map((s) => s.trim())
                                .filter(Boolean)
                                .join(', '),
                              entry.waypointsAddress
                                ?.split(' | ')
                                .map((s) => s.trim())
                                .filter(Boolean)
                                .join(', '),
                              entry.waypointsPhone
                                ?.split(' | ')
                                .map((s) => s.trim())
                                .filter(Boolean)
                                .join(', '),
                            ]
                              .filter(Boolean)
                              .join(' / ')}
                          </div>
                        )}
                        {(entry.destinationAddress || entry.destinationPhone || entry.destinationManager) && (
                          <div>
                            도착:{' '}
                            {[
                              entry.destinationManager,
                              entry.destinationAddress,
                              entry.destinationPhone,
                            ]
                              .filter(Boolean)
                              .join(' / ')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Tonnage Comparison Grid */}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 items-center">
                    <div>
                      <div className="text-[11px] text-slate-500">요청톤수 · 대수</div>
                      <div
                        className={`mt-0.5 ${
                          hasError
                            ? 'text-red-700 font-semibold'
                            : isOverRequested
                              ? 'text-amber-700 font-medium'
                              : 'text-slate-700 font-medium'
                        }`}
                      >
                        {reqShort} · {entry.vehicleCount ?? 1}대
                      </div>
                    </div>
                    <div className="text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="text-[11px] text-slate-500">확정톤수</div>
                      <div className="mt-0.5 flex items-center justify-end gap-1">
                        <span
                          className={`font-bold ${
                            isConsolidated
                              ? 'text-blue-800'
                              : entry.confirmedTonnage === '검증대기'
                                ? 'text-amber-700'
                                : 'text-slate-900'
                          }`}
                        >
                          {entry.confirmedTonnage}
                        </span>
                        {entry.confirmedTonnage === '검증대기' && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateConfirmedTonnage(
                                entry.id,
                                recShort,
                                isOverRequested
                                  ? `실적재량 검증 후 ${entry.requestedTonnage}→${recommendation.recommendedTonnage} 하향 조정`
                                  : `${recommendation.recommendedTonnage} 표준 적재 기준 적용`
                              )
                            }
                            title="권장톤수로 즉시 확정"
                            className="p-1 text-blue-700 bg-blue-50 hover:bg-blue-100 rounded transition-colors"
                          >
                            <ArrowDownRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Notes */}
                  {entry.notes && (
                    <div className="text-xs text-slate-600 bg-slate-50 rounded px-2.5 py-2 leading-relaxed">
                      <span className="font-semibold text-slate-700">비고:</span> {entry.notes}
                    </div>
                  )}

                  {/* Mobile Action Buttons */}
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenKakaoCopy(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-blue-50 hover:text-blue-800 rounded transition-colors min-h-[36px]"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        카톡
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors min-h-[36px]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(entry.id)}
                        aria-label="삭제"
                        className="inline-flex items-center justify-center px-2.5 py-1.5 text-xs text-slate-500 bg-slate-100 hover:bg-red-50 hover:text-red-600 rounded transition-colors min-h-[36px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop 16-Column Operational Ledger Table (>= md) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="bg-[#1e3a8a] text-white border-b border-blue-950">
                <th className="py-2.5 px-2.5 font-semibold text-center whitespace-nowrap border-r border-blue-800/60">
                  NO
                </th>
                <th className="py-2.5 px-2.5 font-semibold text-center whitespace-nowrap border-r border-blue-800/60">
                  관리
                </th>
                <th className="py-2.5 px-2.5 font-semibold text-center whitespace-nowrap border-r border-blue-800/60">
                  배차상태
                </th>
                <th className="py-2 px-1.5 font-semibold text-center whitespace-nowrap border-r border-blue-800/60 text-[11px] w-[62px]">
                  요청일
                </th>
                <th className="py-2 px-1.5 font-semibold text-center leading-tight border-r border-blue-800/60 text-[11px] w-[62px]">
                  상차<br />예정일
                </th>
                <th className="py-2 px-1.5 font-semibold whitespace-nowrap border-r border-blue-800/60 text-[11px] w-[76px]">
                  요청자
                </th>
                <th className="py-2 px-1.5 font-semibold text-center leading-tight border-r border-blue-800/60 text-[11px] w-[48px]">
                  품목<br />구분
                </th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap border-r border-blue-800/60 min-w-[180px]">
                  {itemNameLabel}
                </th>
                <th className="py-2 px-1.5 font-semibold text-center leading-tight border-r border-blue-800/60 text-[11px] w-[54px]">
                  요청<br />톤수
                </th>
                <th className="py-2 px-1.5 font-semibold text-center leading-tight border-r border-blue-800/60 text-[11px] w-[38px]">
                  차량<br />대수
                </th>
                <th className="py-2 px-1.5 font-semibold text-center leading-tight border-r border-blue-800/60 text-[11px] w-[58px]">
                  확정<br />톤수
                </th>
                <th className="py-2.5 px-2.5 font-semibold text-center whitespace-nowrap border-r border-blue-800/60">
                  중복/합차체크<span className="block text-[10px] font-normal text-blue-200">(±1일 자동감지)</span>
                </th>
                <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap border-r border-blue-800/60 min-w-[240px]">
                  출발 · 경유 · 도착
                </th>
                <th className="py-2 px-2 font-semibold text-[11px] leading-tight w-[100px] max-w-[110px] break-keep">
                  {notesLabel}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={14} className="py-12 text-center text-slate-500">
                    조건에 해당하는 배차 내역이 없습니다. 검색어나 필터를 초기화해 보세요.
                  </td>
                </tr>
              ) : (
                filtered.map(({ entry, recommendation, issues, overlap, isOverRequested }) => {
                  const reqShort = formatShortTonnage(
                    entry.requestedTonnage,
                    entry.requestedBodyType
                  );
                  const recShort = formatShortTonnage(
                    recommendation.recommendedTonnage,
                    recommendation.suggestedBodyType
                  );
                  const isConsolidated = entry.confirmedTonnage.startsWith('합차');
                  const hasError = issues.some((i) => i.level === 'error');

                  const overlapCellStyle =
                    overlap.status === '중복주의'
                      ? 'bg-red-50 text-red-700 font-semibold'
                      : overlap.status === '합차권장'
                        ? 'bg-amber-50 text-amber-800 font-semibold'
                        : overlap.status === '합차완료'
                          ? 'bg-blue-50 text-blue-800 font-semibold'
                          : 'bg-emerald-50/80 text-emerald-800 font-semibold';

                  return (
                    <tr
                      key={entry.id}
                      className="transition-colors hover:bg-slate-50/90"
                    >
                      <td className="py-2.5 px-2.5 text-center font-mono-tabular border-r border-slate-100 whitespace-nowrap">
                        <span className="block text-[10px] font-normal text-slate-400 leading-tight">
                          {formatDispatchMonthLabel(entry)}
                        </span>
                        <span className="font-semibold text-slate-700">{entry.no}</span>
                      </td>
                      <td className="py-2 px-2 text-center whitespace-nowrap border-r border-slate-100">
                        <div className="inline-flex flex-col items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenKakaoCopy(entry)}
                            title="카톡 요청 양식 복사"
                            className="p-1 text-slate-500 hover:text-blue-800 hover:bg-blue-50 rounded transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(entry)}
                            title="수정 및 적재 검증"
                            className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(entry.id)}
                            title="삭제"
                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                      <td
                        className="py-2 px-2 text-center whitespace-nowrap border-r border-slate-100"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex flex-col items-stretch gap-1">
                          {DISPATCH_STATUS_BUTTONS.map((btn) => {
                            const active = (entry.dispatchStatus || '') === btn.value;
                            return (
                              <button
                                key={btn.value}
                                type="button"
                                onClick={() =>
                                  onUpdateDispatchStatus(entry.id, active ? '' : btn.value)
                                }
                                className={`px-2 py-0.5 text-[11px] rounded border transition-colors whitespace-nowrap ${
                                  active ? btn.activeClass : btn.idleClass
                                }`}
                              >
                                {btn.value}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-2 px-1.5 text-center font-mono-tabular text-[11px] text-slate-600 whitespace-nowrap border-r border-slate-100">
                        {entry.requestDate.length === 10 && entry.requestDate.startsWith('20')
                          ? entry.requestDate.slice(2)
                          : entry.requestDate}
                      </td>
                      <td className="py-2 px-1.5 text-center font-mono-tabular text-[11px] font-medium text-slate-900 whitespace-nowrap border-r border-slate-100">
                        {entry.loadingDate.length === 10 && entry.loadingDate.startsWith('20')
                          ? entry.loadingDate.slice(2)
                          : entry.loadingDate}
                      </td>
                      <td className="py-2 px-1.5 text-[11px] text-slate-800 whitespace-nowrap border-r border-slate-100 max-w-[82px]">
                        <div className="leading-tight truncate">{entry.requester}</div>
                        {entry.contact && (
                          <div className="text-[10px] font-mono-tabular tracking-tight text-slate-500 mt-0.5 leading-tight">
                            {entry.contact}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-1.5 text-center text-[11px] leading-tight text-slate-700 border-r border-slate-100 max-w-[52px] break-keep">
                        {entry.itemCategory}
                      </td>
                      <td className="py-2.5 px-3 text-slate-900 font-medium border-r border-slate-100">
                        {entry.itemName}
                      </td>
                      <td className="py-2 px-1.5 text-center text-[11px] leading-tight border-r border-slate-100 max-w-[62px] break-keep">
                        <span
                          className={
                            hasError
                              ? 'text-red-700 font-semibold'
                              : isOverRequested
                                ? 'text-amber-700 font-medium'
                                : 'text-slate-700'
                          }
                        >
                          {reqShort}
                        </span>
                      </td>
                      <td className="py-2 px-1.5 text-center font-mono-tabular text-[11px] font-medium text-slate-900 whitespace-nowrap border-r border-slate-100">
                        {entry.vehicleCount ?? 1}대
                      </td>
                      <td
                        className="py-2 px-1.5 text-center text-[11px] leading-tight border-r border-slate-100 max-w-[66px] break-keep"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-center gap-0.5">
                          <span
                            className={`font-bold ${
                              isConsolidated
                                ? 'text-blue-800'
                                : entry.confirmedTonnage === '검증대기'
                                  ? 'text-amber-700'
                                  : 'text-slate-900'
                            }`}
                          >
                            {entry.confirmedTonnage}
                          </span>
                          {entry.confirmedTonnage === '검증대기' && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateConfirmedTonnage(
                                  entry.id,
                                  recShort,
                                  isOverRequested
                                    ? `실적재량 검증 후 ${entry.requestedTonnage}→${recommendation.recommendedTonnage} 하향 조정`
                                    : `${recommendation.recommendedTonnage} 표준 적재 기준 적용`
                                )
                              }
                              title="권장톤수로 즉시 확정"
                              className="p-0.5 text-blue-700 hover:bg-blue-100 rounded transition-colors shrink-0"
                            >
                              <ArrowDownRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-2.5 text-center whitespace-nowrap border-r border-slate-100 ${overlapCellStyle}`}
                      >
                        {overlap.status}
                      </td>
                      <td className="py-1.5 px-2.5 text-slate-800 border-r border-slate-100 min-w-[240px]">
                        <div className="divide-y divide-slate-100 text-[11px] leading-snug">
                          <div className="pb-1">
                            <span className="inline-block w-7 font-semibold text-blue-800">출발</span>
                            <span className="font-medium text-slate-900">{entry.origin}</span>
                            {(entry.originAddress || entry.originManager || entry.originPhone) && (
                              <span className="text-slate-500 ml-1">
                                (
                                {[entry.originManager, entry.originAddress, entry.originPhone]
                                  .filter(Boolean)
                                  .join(' / ')}
                                )
                              </span>
                            )}
                          </div>
                          <div className="py-1 text-slate-600">
                            <span className="inline-block w-7 font-semibold text-slate-500">경유</span>
                            <span>{entry.waypoints || '-'}</span>
                            {(entry.waypointsAddress ||
                              entry.waypointsPhone ||
                              entry.waypointsManager) && (
                              <span className="text-slate-500 ml-1">
                                (
                                {[
                                  entry.waypointsManager
                                    ?.split(' | ')
                                    .map((s) => s.trim())
                                    .filter(Boolean)
                                    .join(', '),
                                  entry.waypointsAddress
                                    ?.split(' | ')
                                    .map((s) => s.trim())
                                    .filter(Boolean)
                                    .join(', '),
                                  entry.waypointsPhone
                                    ?.split(' | ')
                                    .map((s) => s.trim())
                                    .filter(Boolean)
                                    .join(', '),
                                ]
                                  .filter(Boolean)
                                  .join(' / ')}
                                )
                              </span>
                            )}
                          </div>
                          <div className="pt-1">
                            <span className="inline-block w-7 font-semibold text-emerald-700">도착</span>
                            <span className="font-medium text-slate-900">{entry.destination}</span>
                            {(entry.destinationAddress ||
                              entry.destinationPhone ||
                              entry.destinationManager) && (
                              <span className="text-slate-500 ml-1">
                                (
                                {[
                                  entry.destinationManager,
                                  entry.destinationAddress,
                                  entry.destinationPhone,
                                ]
                                  .filter(Boolean)
                                  .join(' / ')}
                                )
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-2 px-2 text-[11px] text-slate-700 leading-snug w-[100px] max-w-[110px] break-words">
                        {entry.notes || '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
};
