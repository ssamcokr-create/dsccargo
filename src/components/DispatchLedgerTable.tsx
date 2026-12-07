import React, { useMemo, useState } from 'react';
import {
  Calendar,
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
  getDispatchMonthKey,
  resolveTonnageClass,
  validateDispatchRequest,
} from '../utils/dispatchEngine';

interface DispatchLedgerTableProps {
  entries: DispatchEntry[];
  overlapMap: Record<string, OverlapAnalysis>;
  notesLabel?: string;
  itemNameLabel?: string;
  categoryOptions?: string[];
  selectedYear: string;
  selectedMonth: string;
  onChangeYear: (year: string) => void;
  onChangeMonth: (month: string) => void;
  onEdit: (entry: DispatchEntry) => void;
  onDelete: (id: string) => void;
  onUpdateConfirmedTonnage: (id: string, confirmed: string, noteAppend?: string) => void;
  onUpdateDispatchStatus: (id: string, status: DispatchStatus) => void;
  onConsolidate?: (id: string, anchorEntry: DispatchEntry, combinedNote: string) => void;
  onOpenKakaoCopy: (entry: DispatchEntry) => void;
}

type FilterMode = 'all' | 'action_needed' | 'consolidated' | 'normal';

const MONTH_OPTIONS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

const DISPATCH_STATUS_BUTTONS: Array<{
  value: Exclude<DispatchStatus, ''>;
  activeClass: string;
  idleClass: string;
}> = [
  {
    value: '배차대기',
    activeClass: 'bg-amber-500 text-[#111113] border-amber-500 font-bold',
    idleClass: 'bg-[#111113] text-[#f2efeb]/65 border-[#f2efeb]/15 hover:border-amber-500 hover:text-amber-400',
  },
  {
    value: '배차완료',
    activeClass: 'bg-[#27c96d] text-[#111113] border-[#27c96d] font-bold',
    idleClass: 'bg-[#111113] text-[#f2efeb]/65 border-[#f2efeb]/15 hover:border-[#27c96d] hover:text-[#27c96d]',
  },
  {
    value: '배차취소',
    activeClass: 'bg-[#fdba74] text-[#111113] border-[#fdba74] font-bold',
    idleClass: 'bg-[#111113] text-[#f2efeb]/65 border-[#f2efeb]/15 hover:border-[#fdba74] hover:text-[#fdba74]',
  },
];

export const DispatchLedgerTable: React.FC<DispatchLedgerTableProps> = ({
  entries,
  overlapMap,
  notesLabel = '비고(절감사유/특이사항)',
  itemNameLabel = '사용내역(품명)',
  categoryOptions = ['부품', '용접지그', '용접부스', '조립설비', '기타'],
  selectedYear,
  selectedMonth,
  onChangeYear,
  onChangeMonth,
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
  const [loadingDateSort, setLoadingDateSort] = useState<'asc' | 'desc'>('asc');

  const { availableYears, hasUnspecifiedYear, monthCountsForSelectedYear } = useMemo(() => {
    const yearSet = new Set<string>();
    let unspecified = false;
    const monthCounts: Record<string, number> = {};
    for (const m of MONTH_OPTIONS) monthCounts[m] = 0;

    for (const entry of entries) {
      const monthKey = getDispatchMonthKey(entry);
      if (monthKey === '미지정') {
        unspecified = true;
        continue;
      }
      const year = monthKey.slice(0, 4);
      const month = monthKey.slice(5, 7);
      yearSet.add(year);
      if (selectedYear === '전체' || selectedYear === year) {
        monthCounts[month] = (monthCounts[month] || 0) + 1;
      }
    }

    return {
      availableYears: Array.from(yearSet).sort((a, b) => b.localeCompare(a)),
      hasUnspecifiedYear: unspecified,
      monthCountsForSelectedYear: monthCounts,
    };
  }, [entries, selectedYear]);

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
      const monthKey = getDispatchMonthKey(entry);

      return {
        entry,
        monthKey,
        recommendation,
        issues,
        overlap,
        isOverRequested,
        needsReview,
      };
    });
  }, [entries, overlapMap]);

  const periodEnriched = useMemo(() => {
    return enriched.filter(({ monthKey }) => {
      if (selectedYear === '미지정') {
        return monthKey === '미지정';
      }
      if (selectedYear !== '전체' && !monthKey.startsWith(`${selectedYear}-`)) {
        return false;
      }
      if (selectedMonth !== '전체') {
        if (monthKey === '미지정') return false;
        if (monthKey.slice(5, 7) !== selectedMonth) return false;
      }
      return true;
    });
  }, [enriched, selectedYear, selectedMonth]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const oq = originFilter.trim().toLowerCase();
    const dq = destinationFilter.trim().toLowerCase();
    const iq = itemNameFilter.trim().toLowerCase();

    const list = periodEnriched.filter(({ entry, needsReview }) => {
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

    return [...list].sort((a, b) => {
      const dateA = (a.entry.loadingDate || a.entry.requestDate || '').trim();
      const dateB = (b.entry.loadingDate || b.entry.requestDate || '').trim();
      if (!dateA && !dateB) return a.entry.no - b.entry.no;
      if (!dateA) return 1;
      if (!dateB) return -1;
      const cmp =
        loadingDateSort === 'asc'
          ? dateA.localeCompare(dateB)
          : dateB.localeCompare(dateA);
      if (cmp !== 0) return cmp;
      const timeA = (a.entry.loadingTime || '').trim();
      const timeB = (b.entry.loadingTime || '').trim();
      const timeCmp =
        loadingDateSort === 'asc'
          ? timeA.localeCompare(timeB)
          : timeB.localeCompare(timeA);
      if (timeCmp !== 0) return timeCmp;
      return a.entry.no - b.entry.no;
    });
  }, [
    periodEnriched,
    searchQuery,
    originFilter,
    destinationFilter,
    itemNameFilter,
    categoryFilter,
    statusFilter,
    loadingDateSort,
  ]);

  const hasAnyFilter = Boolean(
    originFilter ||
      destinationFilter ||
      itemNameFilter ||
      searchQuery ||
      categoryFilter !== '전체' ||
      selectedYear !== '전체' ||
      selectedMonth !== '전체'
  );

  return (
    <div className="space-y-4">
      {/* Filter & Search Bar */}
      <div className="bg-[#1c1c1f] border border-[#f2efeb]/15 px-4 py-3.5 space-y-3">
        {/* Year / Month Period Query Strip */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 pb-2.5 border-b border-[#f2efeb]/12">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular font-bold text-[#fdba74]">
              <Calendar className="w-3.5 h-3.5" />
              년·월별 조회
            </span>

            <select
              value={selectedYear}
              onChange={(e) => {
                const nextYear = e.target.value;
                onChangeYear(nextYear);
                if (nextYear === '미지정') {
                  onChangeMonth('전체');
                }
              }}
              aria-label="년도별 필터"
              className={`h-8 border bg-[#111113] px-2.5 text-xs font-mono-tabular font-bold focus:outline-none focus:border-[#fdba74] ${
                selectedYear !== '전체'
                  ? 'border-[#fdba74] text-[#fdba74]'
                  : 'border-[#f2efeb]/15 text-[#f2efeb]'
              }`}
            >
              <option value="전체">전체 년도 ({entries.length})</option>
              {availableYears.map((year) => (
                <option key={year} value={year}>
                  {year}년
                </option>
              ))}
              {hasUnspecifiedYear && <option value="미지정">날짜 미지정</option>}
            </select>

            <select
              value={selectedMonth}
              onChange={(e) => onChangeMonth(e.target.value)}
              disabled={selectedYear === '미지정'}
              aria-label="월별 필터"
              className={`h-8 border bg-[#111113] px-2.5 text-xs font-mono-tabular font-bold focus:outline-none focus:border-[#fdba74] disabled:opacity-40 ${
                selectedMonth !== '전체'
                  ? 'border-[#fdba74] text-[#fdba74]'
                  : 'border-[#f2efeb]/15 text-[#f2efeb]'
              }`}
            >
              <option value="전체">전체 월</option>
              {MONTH_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {Number(m)}월 ({monthCountsForSelectedYear[m] || 0})
                </option>
              ))}
            </select>
          </div>

          {/* 1-Click Quick Month Strip */}
          {selectedYear !== '미지정' && (
            <div className="flex items-center border border-[#f2efeb]/15 bg-[#111113] divide-x divide-[#f2efeb]/12 overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => onChangeMonth('전체')}
                className={`px-2.5 py-1 text-[11px] font-mono-tabular transition-colors whitespace-nowrap shrink-0 ${
                  selectedMonth === '전체'
                    ? 'bg-[#fdba74] text-[#111113] font-bold'
                    : 'text-[#f2efeb]/65 hover:text-[#f2efeb] hover:bg-[#1c1c1f]'
                }`}
              >
                전체
              </button>
              {MONTH_OPTIONS.map((m) => {
                const count = monthCountsForSelectedYear[m] || 0;
                const active = selectedMonth === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onChangeMonth(active ? '전체' : m)}
                    className={`px-2 py-1 text-[11px] font-mono-tabular transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-[#fdba74] text-[#111113] font-bold'
                        : count > 0
                          ? 'text-[#f2efeb]/85 hover:text-[#f2efeb] hover:bg-[#1c1c1f]'
                          : 'text-[#f2efeb]/30 hover:text-[#f2efeb]/60'
                    }`}
                  >
                    {Number(m)}월
                    {count > 0 && (
                      <span className={`ml-0.5 text-[10px] ${active ? 'text-[#111113]/80' : 'text-[#fdba74]'}`}>
                        ({count})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
            <div className="flex items-center border border-[#f2efeb]/15 bg-[#111113] divide-x divide-[#f2efeb]/15 overflow-x-auto max-w-full">
              {(
                [
                  { id: 'all', label: `전체 (${periodEnriched.length})` },
                  {
                    id: 'action_needed',
                    label: `검증·합차 필요 (${periodEnriched.filter((x) => x.needsReview).length})`,
                  },
                  {
                    id: 'consolidated',
                    label: `합차완료 (${periodEnriched.filter((x) => x.entry.confirmedTonnage.startsWith('합차')).length})`,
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
                  className={`px-3 py-1.5 text-[11px] font-mono-tabular transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-[#fdba74] text-[#111113] font-bold'
                      : 'text-[#f2efeb]/65 hover:text-[#f2efeb] hover:bg-[#1c1c1f]'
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
              className="h-9 sm:h-8 border border-[#f2efeb]/15 bg-[#111113] px-2.5 text-xs font-medium text-[#f2efeb] focus:outline-none focus:border-[#fdba74]"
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
            <Search className="w-4 h-4 text-[#f2efeb]/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="전체 통합 검색 (요청자, 경유지, 비고...)"
              className="w-full h-9 pl-9 pr-3 text-xs border border-[#f2efeb]/15 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:outline-none focus:border-[#fdba74]"
            />
          </div>
        </div>

        {/* Instant Filter Inputs: 상차지 / 하차지 / 품목명 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-12 gap-2 pt-2.5 border-t border-[#f2efeb]/12">
          <div className="lg:col-span-3 relative">
            <Search className="w-3.5 h-3.5 text-[#f2efeb]/45 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value)}
              aria-label="상차지 즉시 필터"
              placeholder="상차지(출발지) 검색..."
              className="w-full h-8 pl-8 pr-2.5 text-xs border border-[#f2efeb]/15 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:outline-none focus:border-[#fdba74]"
            />
          </div>
          <div className="lg:col-span-3 relative">
            <Search className="w-3.5 h-3.5 text-[#f2efeb]/45 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={destinationFilter}
              onChange={(e) => setDestinationFilter(e.target.value)}
              aria-label="하차지 즉시 필터"
              placeholder="하차지(도착지) 검색..."
              className="w-full h-8 pl-8 pr-2.5 text-xs border border-[#f2efeb]/15 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:outline-none focus:border-[#fdba74]"
            />
          </div>
          <div className="lg:col-span-5 relative">
            <Search className="w-3.5 h-3.5 text-[#f2efeb]/45 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={itemNameFilter}
              onChange={(e) => setItemNameFilter(e.target.value)}
              aria-label="품목명 즉시 필터"
              placeholder="품목명(사용내역) 검색..."
              className="w-full h-8 pl-8 pr-2.5 text-xs border border-[#f2efeb]/15 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:outline-none focus:border-[#fdba74]"
            />
          </div>
          <div className="lg:col-span-1 flex items-center justify-end">
            {hasAnyFilter && (
              <button
                type="button"
                onClick={() => {
                  setOriginFilter('');
                  setDestinationFilter('');
                  setItemNameFilter('');
                  setSearchQuery('');
                  setCategoryFilter('전체');
                  onChangeYear('전체');
                  onChangeMonth('전체');
                }}
                className="w-full h-8 px-2.5 text-[11px] font-mono-tabular font-bold border border-[#fdba74] bg-[#111113] text-[#fdba74] hover:bg-[#fdba74] hover:text-[#111113] transition-colors whitespace-nowrap"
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
          <div className="bg-[#1c1c1f] border border-[#f2efeb]/15 py-10 px-4 text-center text-xs text-[#f2efeb]/60">
            조건에 해당하는 배차 내역이 없습니다. 검색어나 필터를 초기화해 보세요.
          </div>
        ) : (
          filtered.map(({ entry, issues, overlap, isOverRequested }) => {
            const reqShort = formatShortTonnage(entry.requestedTonnage, entry.requestedBodyType);
            const hasError = issues.some((i) => i.level === 'error');

            const overlapTextStyle =
              overlap.status === '중복주의'
                ? 'bg-[#fdba74] text-[#111113] border-[#fdba74]'
                : overlap.status === '합차권장'
                  ? 'bg-amber-500 text-[#111113] border-amber-500'
                  : overlap.status === '합차완료'
                    ? 'bg-[#f2efeb] text-[#111113] border-[#f2efeb]'
                    : 'bg-[#27c96d] text-[#111113] border-[#27c96d]';

            return (
              <div
                key={`mobile-${entry.id}`}
                className="bg-[#1c1c1f] border border-[#f2efeb]/20 overflow-hidden transition-colors"
              >
                {/* Card Top Header */}
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#111113] border-b border-[#f2efeb]/15 text-[#f2efeb]">
                  <div className="flex items-center gap-2 text-xs font-mono-tabular min-w-0">
                    <span className="font-bold">
                      {formatDispatchMonthLabel(entry)} · NO.{entry.no}
                    </span>
                    <span className="text-[#f2efeb]/35" aria-hidden="true">·</span>
                    <span className="font-semibold whitespace-nowrap text-[#f2efeb]/85">상차 {entry.loadingDate}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-mono-tabular font-bold border whitespace-nowrap shrink-0 ${overlapTextStyle}`}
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
                          className={`px-2.5 py-1 text-[11px] font-mono-tabular border transition-colors ${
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
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#f2efeb]/60">
                      <span className="font-bold text-[#f2efeb]">
                        {entry.requester}
                        {entry.contact ? ` (${entry.contact})` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.itemCategory}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">요청 {entry.requestDate}</span>
                    </div>
                    <div className="mt-1 text-sm font-extrabold text-[#f2efeb] leading-snug">
                      {entry.itemName}
                    </div>
                  </div>

                  {/* Route Line */}
                  <div className="bg-[#111113] border border-[#f2efeb]/15 px-3 py-2 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-[#fdba74]">{entry.origin}</span>
                      <span className="text-[#f2efeb]/45">→</span>
                      {entry.waypoints && entry.waypoints !== '-' && (
                        <>
                          <span className="text-[#f2efeb]">(경유: {entry.waypoints})</span>
                          <span className="text-[#f2efeb]/45">→</span>
                        </>
                      )}
                      <span className="font-bold text-[#fdba74]">{entry.destination}</span>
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
                      <div className="text-[11px] text-[#f2efeb]/65 space-y-0.5 pt-1 border-t border-[#f2efeb]/12">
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
                  <div className="pt-2 border-t border-[#f2efeb]/12">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-mono-tabular text-[#f2efeb]/60">요청톤수 · 대수</div>
                      <div
                        className={`text-right text-[15px] font-extrabold leading-tight tabular-nums ${
                          hasError
                            ? 'text-[#fdba74]'
                            : isOverRequested
                              ? 'text-amber-400'
                              : 'text-[#f2efeb]'
                        }`}
                      >
                        {reqShort} · {entry.vehicleCount ?? 1}대
                      </div>
                    </div>
                  </div>

                  {/* Notes */}
                  {entry.notes && (
                    <div className="text-xs text-[#f2efeb]/90 bg-[#111113] border border-[#f2efeb]/15 px-2.5 py-2 leading-relaxed">
                      <span className="font-bold text-[#fdba74]">비고:</span> {entry.notes}
                    </div>
                  )}

                  {/* Mobile Action Buttons */}
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#f2efeb]/12">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenKakaoCopy(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono-tabular font-bold text-[#f2efeb] bg-[#111113] border border-[#f2efeb]/25 hover:border-[#fdba74] hover:text-[#fdba74] transition-colors min-h-[36px]"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        카톡
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono-tabular font-bold text-[#f2efeb] bg-[#111113] border border-[#f2efeb]/25 hover:border-[#fdba74] hover:text-[#fdba74] transition-colors min-h-[36px]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(entry.id)}
                        aria-label="삭제"
                        className="inline-flex items-center justify-center px-2.5 py-1.5 text-xs text-[#f2efeb]/65 bg-[#111113] border border-[#f2efeb]/20 hover:border-[#fdba74] hover:text-[#fdba74] transition-colors min-h-[36px]"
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

      {/* Desktop Operational Ledger Table (>= md) */}
      <div className="hidden md:block bg-[#111113] border border-[#f2efeb]/15 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="bg-[#1c1c1f] text-[#f2efeb]/75 border-b-2 border-[#f2efeb] font-mono-tabular">
                <th className="py-3 px-2.5 font-bold text-center whitespace-nowrap border-r border-[#f2efeb]/12">
                  NO
                </th>
                <th className="py-3 px-2.5 font-bold text-center whitespace-nowrap border-r border-[#f2efeb]/12">
                  관리
                </th>
                <th className="py-3 px-2.5 font-bold text-center whitespace-nowrap border-r border-[#f2efeb]/12">
                  배차상태
                </th>
                <th className="py-3 px-2.5 font-bold text-center whitespace-nowrap border-r border-[#f2efeb]/12">
                  중복/합차체크<span className="block text-[10px] font-normal text-[#f2efeb]/50">(±1일 자동감지)</span>
                </th>
                <th className="py-2.5 px-1.5 font-bold text-center leading-tight border-r border-[#f2efeb]/12 text-[11px] w-[76px]">
                  <button
                    type="button"
                    onClick={() =>
                      setLoadingDateSort((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                    }
                    title={
                      loadingDateSort === 'asc'
                        ? '상차일 빠른 날짜순 정렬 중 (클릭 시 최신순 전환)'
                        : '상차일 최신 날짜순 정렬 중 (클릭 시 빠른 날짜순 전환)'
                    }
                    className="w-full inline-flex flex-col items-center justify-center hover:text-[#fdba74] transition-colors"
                  >
                    <span>
                      상차일{' '}
                      <span className="text-[#fdba74]">
                        {loadingDateSort === 'asc' ? '↑' : '↓'}
                      </span>
                    </span>
                    <span>요청자</span>
                  </button>
                </th>
                <th className="py-2.5 px-1.5 font-bold text-center leading-tight border-r border-[#f2efeb]/12 text-[11px] w-[62px]">
                  요청톤수<br />차량대수
                </th>
                <th className="py-3 px-3 font-bold whitespace-nowrap border-r border-[#f2efeb]/12 min-w-[180px]">
                  {itemNameLabel}
                </th>
                <th className="py-3 px-2.5 font-bold whitespace-nowrap border-r border-[#f2efeb]/12 min-w-[240px]">
                  출발 · 경유 · 도착
                </th>
                <th className="py-2.5 px-2 font-bold text-[11px] leading-tight w-[100px] max-w-[110px] break-keep">
                  {notesLabel}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f2efeb]/12">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-[#f2efeb]/55">
                    조건에 해당하는 배차 내역이 없습니다. 검색어나 필터를 초기화해 보세요.
                  </td>
                </tr>
              ) : (
                filtered.map(({ entry, issues, overlap, isOverRequested }) => {
                  const reqShort = formatShortTonnage(
                    entry.requestedTonnage,
                    entry.requestedBodyType
                  );
                  const hasError = issues.some((i) => i.level === 'error');

                  const overlapCellStyle =
                    overlap.status === '중복주의'
                      ? 'bg-[#fdba74]/15 text-[#fed7aa] font-bold'
                      : overlap.status === '합차권장'
                        ? 'bg-amber-500/15 text-amber-400 font-bold'
                        : overlap.status === '합차완료'
                          ? 'bg-[#f2efeb]/10 text-[#f2efeb] font-bold'
                          : 'bg-[#27c96d]/15 text-[#27c96d] font-bold';

                  return (
                    <tr
                      key={entry.id}
                      className="transition-colors hover:bg-[#1c1c1f]"
                    >
                      <td className="py-3 px-2.5 text-center font-mono-tabular border-r border-[#f2efeb]/12 whitespace-nowrap">
                        <span className="block text-[10px] font-normal text-[#f2efeb]/55 leading-tight">
                          {formatDispatchMonthLabel(entry)}
                        </span>
                        <span className="font-extrabold text-[#f2efeb]">{entry.no}</span>
                      </td>
                      <td className="py-2 px-2 text-center whitespace-nowrap border-r border-[#f2efeb]/12">
                        <div className="inline-flex flex-col items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenKakaoCopy(entry)}
                            title="카톡 요청 양식 복사"
                            className="p-1 text-[#f2efeb]/65 hover:text-[#fdba74] hover:bg-[#fdba74]/10 transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(entry)}
                            title="수정 및 적재 검증"
                            className="p-1 text-[#f2efeb]/65 hover:text-[#f2efeb] hover:bg-[#f2efeb]/10 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(entry.id)}
                            title="삭제"
                            className="p-1 text-[#f2efeb]/65 hover:text-[#fdba74] hover:bg-[#fdba74]/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                      <td
                        className="py-2 px-2 text-center whitespace-nowrap border-r border-[#f2efeb]/12"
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
                                className={`px-2 py-0.5 text-[11px] font-mono-tabular border transition-colors whitespace-nowrap ${
                                  active ? btn.activeClass : btn.idleClass
                                }`}
                              >
                                {btn.value}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td
                        className={`py-3 px-2.5 text-center whitespace-nowrap border-r border-[#f2efeb]/12 font-mono-tabular ${overlapCellStyle}`}
                      >
                        {overlap.status}
                      </td>
                      <td className="py-2 px-1.5 text-center text-xs leading-tight border-r border-[#f2efeb]/12 max-w-[82px] break-keep">
                        <div className="font-mono-tabular font-bold text-[#f2efeb]/85 leading-tight text-xs">
                          {entry.loadingDate.length === 10 && entry.loadingDate.startsWith('20')
                            ? entry.loadingDate.slice(2)
                            : entry.loadingDate}
                        </div>
                        <div className="text-xs text-[#f2efeb] font-semibold truncate mt-0.5 leading-tight">
                          {entry.requester}
                          {entry.contact && (
                            <span className="text-[11px] font-mono-tabular text-[#f2efeb]/55 ml-0.5">
                              ({entry.contact})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-1.5 text-center text-xs leading-tight border-r border-[#f2efeb]/12 max-w-[76px] break-keep">
                        <div className="leading-tight">
                          <span
                            className={`text-[13px] ${
                              hasError
                                ? 'text-[#fdba74] font-bold'
                                : isOverRequested
                                  ? 'text-amber-400 font-bold'
                                  : 'text-[#f2efeb] font-bold'
                            }`}
                          >
                            {reqShort}
                          </span>
                        </div>
                        <div className="text-[13px] font-mono-tabular font-bold text-[#f2efeb]/75 mt-0.5 leading-tight">
                          {entry.vehicleCount ?? 1}대
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[#f2efeb] font-semibold border-r border-[#f2efeb]/12">
                        {entry.itemName}
                      </td>
                      <td className="py-1.5 px-2.5 text-[#f2efeb] border-r border-[#f2efeb]/12 min-w-[240px]">
                        <div className="divide-y divide-[#f2efeb]/10 text-[11px] leading-snug">
                          <div className="pb-1">
                            <span className="inline-block w-7 font-mono-tabular font-bold text-[#f2efeb]/75">출발</span>
                            <span className="font-bold text-white">{entry.origin}</span>
                            {(entry.originAddress || entry.originManager || entry.originPhone) && (
                              <span className="text-[#f2efeb]/60 ml-1">
                                (
                                {[entry.originManager, entry.originAddress, entry.originPhone]
                                  .filter(Boolean)
                                  .join(' / ')}
                                )
                              </span>
                            )}
                          </div>
                          <div className="py-1 text-white">
                            <span className="inline-block w-7 font-mono-tabular font-bold text-[#f2efeb]/65">경유</span>
                            <span className="font-semibold text-white">{entry.waypoints || '-'}</span>
                            {(entry.waypointsAddress ||
                              entry.waypointsPhone ||
                              entry.waypointsManager) && (
                              <span className="text-white/80 ml-1">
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
                            <span className="inline-block w-7 font-mono-tabular font-bold text-[#f2efeb]/75">도착</span>
                            <span className="font-bold text-[#fdba74]">{entry.destination}</span>
                            {(entry.destinationAddress ||
                              entry.destinationPhone ||
                              entry.destinationManager) && (
                              <span className="text-[#f2efeb]/60 ml-1">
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
                      <td className="py-2 px-2 text-[11px] text-[#f2efeb]/65 leading-snug w-[100px] max-w-[110px] break-words">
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
