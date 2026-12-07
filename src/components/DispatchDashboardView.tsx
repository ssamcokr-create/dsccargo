import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Calendar,
  FileText,
  FilterX,
  Plus,
  Presentation,
  Truck,
} from 'lucide-react';
import { TONNAGE_ORDER } from '../data/standards';
import { DispatchEntry, OverlapAnalysis } from '../types/dispatch';
import {
  exportDashboardToPdf,
  exportDashboardToPpt,
} from '../utils/dashboardExport';
import {
  calculateRecommendedTonnage,
  getDispatchMonthKey,
  resolveTonnageClass,
} from '../utils/dispatchEngine';

interface DispatchDashboardViewProps {
  entries: DispatchEntry[];
  overlapMap: Record<string, OverlapAnalysis>;
  selectedYear: string;
  selectedMonth: string;
  onChangeYear: (year: string) => void;
  onChangeMonth: (month: string) => void;
  onJumpToLedger: (year?: string, month?: string) => void;
  onCreateNew: () => void;
}

const MONTH_NUMBERS = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '10',
  '11',
  '12',
];

function extractYearMonth(entry: DispatchEntry): { year: string; month: string; monthKey: string } {
  const monthKey = getDispatchMonthKey(entry);
  if (monthKey === '미지정') {
    return { year: '미지정', month: '미지정', monthKey };
  }
  return {
    year: monthKey.slice(0, 4),
    month: monthKey.slice(5, 7),
    monthKey,
  };
}

function isDownsizedEntry(entry: DispatchEntry): boolean {
  if (entry.confirmedTonnage.startsWith('합차') || entry.confirmedTonnage === '검증대기') {
    return false;
  }
  const rec = calculateRecommendedTonnage(
    entry.pltCount,
    entry.jigSpec,
    entry.totalWeightKg,
    entry.loadingMethod,
    entry.itemName,
    entry.jigQty ?? 1
  );
  const resolvedReq = resolveTonnageClass(entry.requestedTonnage);
  const reqIdx = resolvedReq ? TONNAGE_ORDER.indexOf(resolvedReq) : -1;
  const recIdx = TONNAGE_ORDER.indexOf(rec.recommendedTonnage);
  return (
    reqIdx !== -1 &&
    reqIdx > recIdx &&
    !entry.confirmedTonnage.startsWith(entry.requestedTonnage)
  );
}

function getVehicleCount(entry: DispatchEntry): number {
  return typeof entry.vehicleCount === 'number' &&
    Number.isFinite(entry.vehicleCount) &&
    entry.vehicleCount > 0
    ? entry.vehicleCount
    : 1;
}

export const DispatchDashboardView: React.FC<DispatchDashboardViewProps> = ({
  entries,
  overlapMap,
  selectedYear,
  selectedMonth,
  onChangeYear,
  onChangeMonth,
  onJumpToLedger,
  onCreateNew,
}) => {
  const [exportingType, setExportingType] = useState<'pdf' | 'ppt' | null>(null);
  const [exportError, setExportError] = useState<string>('');

  const { availableYears, hasUnspecified } = useMemo(() => {
    const yearSet = new Set<string>();
    let unspecified = false;
    for (const entry of entries) {
      const { year } = extractYearMonth(entry);
      if (year === '미지정') {
        unspecified = true;
      } else {
        yearSet.add(year);
      }
    }
    return {
      availableYears: Array.from(yearSet).sort((a, b) => b.localeCompare(a)),
      hasUnspecified: unspecified,
    };
  }, [entries]);

  // Entries scoped by Year only (used for the 12-month trend chart so all 12 months stay visible)
  const yearScopedEntries = useMemo(() => {
    if (selectedYear === '전체') return entries;
    return entries.filter((entry) => extractYearMonth(entry).year === selectedYear);
  }, [entries, selectedYear]);

  // Entries scoped by both Year and Month (used for KPI strip & breakdown tables)
  const scopedEntries = useMemo(() => {
    return yearScopedEntries.filter((entry) => {
      if (selectedMonth === '전체' || selectedYear === '미지정') return true;
      return extractYearMonth(entry).month === selectedMonth;
    });
  }, [yearScopedEntries, selectedMonth, selectedYear]);

  // Core KPI stats for the selected period
  const kpiStats = useMemo(() => {
    let totalVehicles = 0;
    let completedCount = 0;
    let pendingStatusCount = 0;
    let cancelledCount = 0;
    let unspecifiedStatusCount = 0;
    let downsizedCount = 0;
    let consolidatedCount = 0;
    let urgentCount = 0;
    let overlapWarningCount = 0;
    let verificationPendingCount = 0;
    let totalPlt = 0;
    let totalJigQty = 0;
    let totalWeightKg = 0;

    for (const entry of scopedEntries) {
      const vehicles = getVehicleCount(entry);
      totalVehicles += vehicles;
      totalPlt += Number.isFinite(entry.pltCount) ? entry.pltCount : 0;
      totalJigQty += typeof entry.jigQty === 'number' && Number.isFinite(entry.jigQty) ? entry.jigQty : 0;
      totalWeightKg += Number.isFinite(entry.totalWeightKg) ? entry.totalWeightKg : 0;

      if (entry.dispatchStatus === '배차완료') completedCount += 1;
      else if (entry.dispatchStatus === '배차대기') pendingStatusCount += 1;
      else if (entry.dispatchStatus === '배차취소') cancelledCount += 1;
      else unspecifiedStatusCount += 1;

      if (entry.confirmedTonnage.startsWith('합차')) {
        consolidatedCount += 1;
      } else if (isDownsizedEntry(entry)) {
        downsizedCount += 1;
      }

      if (entry.confirmedTonnage === '검증대기') {
        verificationPendingCount += 1;
      }
      if (entry.isUrgentException) {
        urgentCount += 1;
      }
      const ov = overlapMap[entry.id];
      if (ov && (ov.status === '합차권장' || ov.status === '중복주의')) {
        overlapWarningCount += 1;
      }
    }

    const activeTotal = Math.max(0, scopedEntries.length - cancelledCount);
    const completionRate =
      activeTotal > 0 ? Math.round((completedCount / activeTotal) * 100) : 0;

    return {
      total: scopedEntries.length,
      totalVehicles,
      completedCount,
      pendingStatusCount,
      cancelledCount,
      unspecifiedStatusCount,
      completionRate,
      downsizedCount,
      consolidatedCount,
      urgentCount,
      overlapWarningCount,
      verificationPendingCount,
      totalPlt,
      totalJigQty,
      totalWeightKg,
    };
  }, [scopedEntries, overlapMap]);

  // 12-Month Breakdown (for selectedYear or all years combined) - Vehicle counts (배차 대수)
  const monthlyStats = useMemo(() => {
    const map = new Map<
      string,
      {
        month: string;
        total: number;
        vehicles: number;
        completedVehicles: number;
        pendingVehicles: number;
        cancelledVehicles: number;
        consolidated: number;
        downsized: number;
        plt: number;
        weightKg: number;
      }
    >();

    for (const m of MONTH_NUMBERS) {
      map.set(m, {
        month: m,
        total: 0,
        vehicles: 0,
        completedVehicles: 0,
        pendingVehicles: 0,
        cancelledVehicles: 0,
        consolidated: 0,
        downsized: 0,
        plt: 0,
        weightKg: 0,
      });
    }

    for (const entry of yearScopedEntries) {
      const { month } = extractYearMonth(entry);
      const bucket = map.get(month);
      if (!bucket) continue;
      const vCount = getVehicleCount(entry);
      bucket.total += 1;
      bucket.vehicles += vCount;
      bucket.plt += entry.pltCount || 0;
      bucket.weightKg += entry.totalWeightKg || 0;

      if (entry.dispatchStatus === '배차완료') bucket.completedVehicles += vCount;
      else if (entry.dispatchStatus === '배차취소') bucket.cancelledVehicles += vCount;
      else bucket.pendingVehicles += vCount;

      if (entry.confirmedTonnage.startsWith('합차')) bucket.consolidated += 1;
      else if (isDownsizedEntry(entry)) bucket.downsized += 1;
    }

    const list = MONTH_NUMBERS.map((m) => map.get(m)!);
    const maxVehicles = Math.max(1, ...list.map((item) => item.vehicles));
    return { list, maxVehicles };
  }, [yearScopedEntries]);

  // Yearly cumulative comparison table (across all registered entries)
  const yearlyStats = useMemo(() => {
    const map = new Map<
      string,
      {
        year: string;
        total: number;
        vehicles: number;
        completed: number;
        pending: number;
        cancelled: number;
        savingsOrConsolidated: number;
        urgent: number;
        plt: number;
        weightKg: number;
      }
    >();

    for (const entry of entries) {
      const { year } = extractYearMonth(entry);
      const current = map.get(year) || {
        year,
        total: 0,
        vehicles: 0,
        completed: 0,
        pending: 0,
        cancelled: 0,
        savingsOrConsolidated: 0,
        urgent: 0,
        plt: 0,
        weightKg: 0,
      };
      current.total += 1;
      current.vehicles += getVehicleCount(entry);
      current.plt += entry.pltCount || 0;
      current.weightKg += entry.totalWeightKg || 0;
      if (entry.dispatchStatus === '배차완료') current.completed += 1;
      else if (entry.dispatchStatus === '배차취소') current.cancelled += 1;
      else current.pending += 1;
      if (entry.confirmedTonnage.startsWith('합차') || isDownsizedEntry(entry)) {
        current.savingsOrConsolidated += 1;
      }
      if (entry.isUrgentException) current.urgent += 1;
      map.set(year, current);
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.year === '미지정') return 1;
      if (b.year === '미지정') return -1;
      return b.year.localeCompare(a.year);
    });
  }, [entries]);

  // Tonnage & Body Type distribution by vehicle count (배차 대수)
  const vehicleBreakdown = useMemo(() => {
    const tonnageCounts = new Map<string, number>();
    for (const t of TONNAGE_ORDER) tonnageCounts.set(t, 0);
    let otherTonnage = 0;

    const bodyCounts = new Map<string, number>();

    for (const entry of scopedEntries) {
      const vCount = getVehicleCount(entry);
      const resolved = resolveTonnageClass(entry.requestedTonnage);
      if (resolved && tonnageCounts.has(resolved)) {
        tonnageCounts.set(resolved, (tonnageCounts.get(resolved) || 0) + vCount);
      } else {
        otherTonnage += vCount;
      }

      const body = (entry.requestedBodyType || '미지정').trim() || '미지정';
      bodyCounts.set(body, (bodyCounts.get(body) || 0) + vCount);
    }

    const tonnageRows: Array<{ label: string; vehicles: number }> = TONNAGE_ORDER.map((ton) => ({
      label: ton,
      vehicles: tonnageCounts.get(ton) || 0,
    }));
    if (otherTonnage > 0) {
      tonnageRows.push({ label: '기타', vehicles: otherTonnage });
    }
    const maxTonnage = Math.max(1, ...tonnageRows.map((r) => r.vehicles));

    const bodyRows = Array.from(bodyCounts.entries())
      .map(([label, vehicles]) => ({ label, vehicles }))
      .sort((a, b) => b.vehicles - a.vehicles);

    return { tonnageRows, maxTonnage, bodyRows };
  }, [scopedEntries]);

  // Requesters, Categories, Routes breakdowns
  const dimensionBreakdowns = useMemo(() => {
    const requesterMap = new Map<
      string,
      { name: string; count: number; vehicles: number; completed: number; optimized: number }
    >();
    const categoryMap = new Map<
      string,
      { name: string; count: number; plt: number; weightKg: number }
    >();
    const routeMap = new Map<
      string,
      { route: string; count: number; vehicles: number; consolidated: number }
    >();

    for (const entry of scopedEntries) {
      const reqName = entry.requester.trim() || '미지정';
      const rItem = requesterMap.get(reqName) || {
        name: reqName,
        count: 0,
        vehicles: 0,
        completed: 0,
        optimized: 0,
      };
      rItem.count += 1;
      rItem.vehicles += getVehicleCount(entry);
      if (entry.dispatchStatus === '배차완료') rItem.completed += 1;
      if (entry.confirmedTonnage.startsWith('합차') || isDownsizedEntry(entry)) {
        rItem.optimized += 1;
      }
      requesterMap.set(reqName, rItem);

      const catName = entry.itemCategory || '기타';
      const cItem = categoryMap.get(catName) || {
        name: catName,
        count: 0,
        plt: 0,
        weightKg: 0,
      };
      cItem.count += 1;
      cItem.plt += entry.pltCount || 0;
      cItem.weightKg += entry.totalWeightKg || 0;
      categoryMap.set(catName, cItem);

      const routeKey = `${entry.origin.trim() || '-'} → ${entry.destination.trim() || '-'}`;
      const rtItem = routeMap.get(routeKey) || {
        route: routeKey,
        count: 0,
        vehicles: 0,
        consolidated: 0,
      };
      rtItem.count += 1;
      rtItem.vehicles += getVehicleCount(entry);
      if (entry.confirmedTonnage.startsWith('합차')) rtItem.consolidated += 1;
      routeMap.set(routeKey, rtItem);
    }

    return {
      requesters: Array.from(requesterMap.values())
        .sort((a, b) => b.count - a.count || b.vehicles - a.vehicles)
        .slice(0, 8),
      categories: Array.from(categoryMap.values()).sort(
        (a, b) => b.count - a.count || b.plt - a.plt
      ),
      routes: Array.from(routeMap.values())
        .sort((a, b) => b.count - a.count || b.vehicles - a.vehicles)
        .slice(0, 8),
    };
  }, [scopedEntries]);

  const activePeriodLabel =
    selectedYear === '전체' && selectedMonth === '전체'
      ? '전체 누적 기간'
      : selectedYear === '미지정'
        ? '날짜 미지정 자료'
        : `${selectedYear === '전체' ? '전체 년도' : `${selectedYear}년`} ${
            selectedMonth === '전체' ? '전체 월' : `${Number(selectedMonth)}월`
          }`;

  const selectedMonthSummary =
    selectedMonth !== '전체' && selectedYear !== '미지정'
      ? monthlyStats.list.find((m) => m.month === selectedMonth) || null
      : null;

  const isFiltered = selectedYear !== '전체' || selectedMonth !== '전체';

  const handleExport = async (type: 'pdf' | 'ppt') => {
    if (scopedEntries.length === 0 || exportingType) return;
    setExportError('');
    setExportingType(type);
    try {
      const payload = {
        periodLabel: activePeriodLabel,
        selectedYear,
        kpiStats,
        monthlyStats: monthlyStats.list,
        yearlyStats,
        tonnageRows: vehicleBreakdown.tonnageRows,
        bodyRows: vehicleBreakdown.bodyRows,
        requesters: dimensionBreakdowns.requesters,
        categories: dimensionBreakdowns.categories,
        routes: dimensionBreakdowns.routes,
      };
      if (type === 'pdf') {
        await exportDashboardToPdf(payload);
      } else {
        await exportDashboardToPpt(payload);
      }
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : `${type.toUpperCase()} 파일 생성 중 오류가 발생했습니다.`
      );
    } finally {
      setExportingType(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Period Selector & Drill-Down Header */}
      <div className="bg-[#1c1c1f] border border-[#f2efeb]/15 px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] font-bold tracking-[0.12em] text-[#fdba74]">
              <BarChart3 className="w-3.5 h-3.5" />
              배차 운영 통계 대시보드
            </span>
            <span className="text-[#f2efeb]/25" aria-hidden="true">/</span>
            <span className="font-mono-tabular text-xs font-bold text-[#f2efeb]">
              {activePeriodLabel}
            </span>
          </div>
          <h2 className="mt-1.5 font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[#f2efeb]">
            년도·월별 용차 배차 실적 및 효율 분석
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center border border-[#f2efeb]/15 bg-[#111113]">
            <span className="px-2.5 py-2 border-r border-[#f2efeb]/15 text-[11px] font-mono-tabular text-[#f2efeb]/55 inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#fdba74]" />
              기간 조회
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
              aria-label="대시보드 년도 선택"
              className="h-9 bg-[#111113] px-3 text-xs font-mono-tabular font-bold text-[#f2efeb] focus:outline-none focus:text-[#fdba74] border-r border-[#f2efeb]/15"
            >
              <option value="전체">전체 년도</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {y}년
                </option>
              ))}
              {hasUnspecified && <option value="미지정">날짜 미지정</option>}
            </select>
            <select
              value={selectedMonth}
              onChange={(e) => onChangeMonth(e.target.value)}
              disabled={selectedYear === '미지정'}
              aria-label="대시보드 월 선택"
              className="h-9 bg-[#111113] px-3 text-xs font-mono-tabular font-bold text-[#f2efeb] focus:outline-none focus:text-[#fdba74] disabled:opacity-40"
            >
              <option value="전체">전체 월 (1~12월)</option>
              {MONTH_NUMBERS.map((m) => (
                <option key={m} value={m}>
                  {Number(m)}월
                </option>
              ))}
            </select>
          </div>

          {isFiltered && (
            <button
              type="button"
              onClick={() => {
                onChangeYear('전체');
                onChangeMonth('전체');
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-[11px] font-mono-tabular font-bold border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]/75 hover:border-[#fdba74] hover:text-[#fdba74] transition-colors whitespace-nowrap shrink-0"
            >
              <FilterX className="w-3.5 h-3.5" />
              전체 기간
            </button>
          )}

          <button
            type="button"
            disabled={scopedEntries.length === 0 || exportingType !== null}
            onClick={() => void handleExport('pdf')}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-[11px] font-mono-tabular font-bold border border-[#f2efeb]/25 bg-[#111113] text-[#f2efeb] hover:border-[#fdba74] hover:text-[#fdba74] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            {exportingType === 'pdf' ? 'PDF 생성 중...' : 'PDF 저장'}
          </button>

          <button
            type="button"
            disabled={scopedEntries.length === 0 || exportingType !== null}
            onClick={() => void handleExport('ppt')}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-[11px] font-mono-tabular font-bold border border-[#f2efeb]/25 bg-[#111113] text-[#f2efeb] hover:border-[#fdba74] hover:text-[#fdba74] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Presentation className="w-3.5 h-3.5" />
            {exportingType === 'ppt' ? 'PPT 생성 중...' : 'PPT 저장'}
          </button>

          <button
            type="button"
            onClick={() => onJumpToLedger(selectedYear, selectedMonth)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-[11px] font-mono-tabular font-bold bg-[#fdba74] text-[#111113] hover:bg-[#f2efeb] hover:text-[#111113] transition-colors whitespace-nowrap shrink-0"
          >
            해당 기간 대장 조회
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {exportError && (
        <div className="bg-[#fdba74]/10 border border-[#fdba74] text-[#fed7aa] text-xs font-semibold px-4 py-2.5 flex items-center justify-between gap-3">
          <span>{exportError}</span>
          <button
            type="button"
            onClick={() => setExportError('')}
            className="font-mono-tabular text-[11px] font-bold underline shrink-0"
          >
            닫기
          </button>
        </div>
      )}

      {/* Empty State when chosen Year/Month has 0 records */}
      {scopedEntries.length === 0 ? (
        <div className="bg-[#1c1c1f] border border-[#f2efeb]/15 px-6 py-16 text-center space-y-4">
          <div className="inline-flex items-center justify-center w-11 h-11 border border-[#f2efeb]/20 bg-[#111113] text-[#fdba74] mx-auto">
            <Truck className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-[#f2efeb]">
              {activePeriodLabel}에 등록된 배차 자료가 없습니다
            </h3>
            <p className="text-xs text-[#f2efeb]/60 max-w-md mx-auto leading-relaxed">
              다른 년도 또는 월을 선택하거나 신규 배차 요청을 등록하면 년·월별 물량, 차량 투입 및 효율화 지표가 즉시 집계됩니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {isFiltered && (
              <button
                type="button"
                onClick={() => {
                  onChangeYear('전체');
                  onChangeMonth('전체');
                }}
                className="px-4 py-2 text-xs font-mono-tabular font-bold border border-[#f2efeb]/25 bg-[#111113] text-[#f2efeb] hover:border-[#fdba74] hover:text-[#fdba74] transition-colors whitespace-nowrap shrink-0"
              >
                전체 누적 통계 보기
              </button>
            )}
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-mono-tabular font-bold bg-[#fdba74] text-[#111113] hover:bg-[#f2efeb] hover:text-[#111113] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              신규 배차 요청 등록
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 3-Column Primary KPI Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 border border-[#f2efeb]/15 bg-[#1c1c1f] divide-y md:divide-y-0 md:divide-x divide-[#f2efeb]/15">
            <div className="p-5">
              <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#f2efeb]/60">
                총 배차 건수 / 투입 차량
              </div>
              <div className="mt-2 flex items-baseline gap-2.5 tabular-nums">
                <span className="font-display text-4xl font-extrabold tracking-tight text-[#f2efeb]">
                  {kpiStats.total}
                </span>
                <span className="text-sm font-bold text-[#f2efeb]/55">건</span>
                <span className="text-[#f2efeb]/25">/</span>
                <span className="font-mono-tabular text-xl font-bold text-[#fdba74]">
                  {kpiStats.totalVehicles}대
                </span>
              </div>
              <div className="mt-2 font-mono-tabular text-[11px] text-[#f2efeb]/55 tabular-nums">
                정상·대기 {kpiStats.total - kpiStats.cancelledCount}건 · 취소 {kpiStats.cancelledCount}건
              </div>
            </div>

            <div className="p-5">
              <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#f2efeb]/60">
                배차 완료율 (취소 제외)
              </div>
              <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                <span className="font-display text-4xl font-extrabold tracking-tight text-[#27c96d]">
                  {kpiStats.completionRate}
                </span>
                <span className="text-sm font-bold text-[#27c96d]">%</span>
              </div>
              <div className="mt-2 font-mono-tabular text-[11px] text-[#f2efeb]/55 tabular-nums">
                완료 {kpiStats.completedCount} · 대기 {kpiStats.pendingStatusCount + kpiStats.unspecifiedStatusCount} · 취소 {kpiStats.cancelledCount}
              </div>
            </div>

            <div className="p-5">
              <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#f2efeb]/60">
                적정 톤수 절감 · 합차 실적
              </div>
              <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                <span className="font-display text-4xl font-extrabold tracking-tight text-[#fdba74]">
                  {kpiStats.downsizedCount + kpiStats.consolidatedCount}
                </span>
                <span className="text-sm font-bold text-[#f2efeb]/55">건 최적화</span>
              </div>
              <div className="mt-2 font-mono-tabular text-[11px] text-[#f2efeb]/55 tabular-nums">
                절감 {kpiStats.downsizedCount} · 합차 {kpiStats.consolidatedCount} · 긴급 {kpiStats.urgentCount}건
              </div>
            </div>
          </div>

          {/* 12-Month Trend Bar Chart (CSS selector 1) */}
          {selectedYear !== '미지정' && (
            <section className="bg-[#1c1c1f] border border-[#f2efeb]/15 p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#f2efeb]/12 pb-3.5">
                <div>
                  <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#fdba74] font-bold">
                    MONTHLY TREND · {selectedYear === '전체' ? '전체 년도 월별 배차 대수 합산' : `${selectedYear}년 월별 배차 대수 추이`}
                  </div>
                  <h3 className="mt-1 text-base font-bold text-[#f2efeb]">
                    월별 배차 대수 및 상태 분포 (월 막대 클릭 시 해당 월 필터링)
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono-tabular text-[#f2efeb]/75 shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-[#27c96d] inline-block" />
                    배차완료
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-amber-500 inline-block" />
                    배차대기·기타
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-[#fdba74] inline-block" />
                    배차취소
                  </span>
                </div>
              </div>

              {/* 12-Column Bar Visualization */}
              <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 sm:gap-3 pt-2">
                {monthlyStats.list.map((m) => {
                  const isActiveMonth = selectedMonth === m.month;
                  const heightPct = m.vehicles > 0 ? Math.max(10, Math.round((m.vehicles / monthlyStats.maxVehicles) * 100)) : 0;
                  const completedPct = m.vehicles > 0 ? (m.completedVehicles / m.vehicles) * 100 : 0;
                  const pendingPct = m.vehicles > 0 ? (m.pendingVehicles / m.vehicles) * 100 : 0;
                  const cancelledPct = m.vehicles > 0 ? (m.cancelledVehicles / m.vehicles) * 100 : 0;

                  return (
                    <button
                      key={m.month}
                      type="button"
                      onClick={() => onChangeMonth(isActiveMonth ? '전체' : m.month)}
                      title={`${Number(m.month)}월: 총 ${m.vehicles}대 (등록 ${m.total}건 / PLT ${m.plt})`}
                      className={`group flex flex-col items-stretch text-left border transition-colors p-2 ${
                        isActiveMonth
                          ? 'bg-[#111113] border-[#fdba74]'
                          : 'bg-[#111113]/60 border-[#f2efeb]/12 hover:border-[#f2efeb]/45 hover:bg-[#111113]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono-tabular tabular-nums">
                        <span className={isActiveMonth ? 'text-[#fdba74] font-bold' : 'text-[#f2efeb]/85 font-bold'}>
                          {m.vehicles > 0 ? `${m.vehicles}대` : '-'}
                        </span>
                        {m.total > 0 && (
                          <span className="text-[10px] text-[#f2efeb]/45 hidden md:inline">
                            {m.total}건
                          </span>
                        )}
                      </div>

                      <div className="h-32 sm:h-36 flex items-end pt-2 pb-1">
                        {m.vehicles > 0 ? (
                          <div
                            className="w-full flex flex-col justify-end overflow-hidden border border-[#f2efeb]/15 transition-all"
                            style={{ height: `${heightPct}%` }}
                          >
                            {m.cancelledVehicles > 0 && (
                              <div
                                className="w-full bg-[#fdba74]"
                                style={{ height: `${cancelledPct}%` }}
                              />
                            )}
                            {m.pendingVehicles > 0 && (
                              <div
                                className="w-full bg-amber-500"
                                style={{ height: `${pendingPct}%` }}
                              />
                            )}
                            {m.completedVehicles > 0 && (
                              <div
                                className="w-full bg-[#27c96d]"
                                style={{ height: `${completedPct}%` }}
                              />
                            )}
                          </div>
                        ) : (
                          <div className="w-full h-[2px] bg-[#f2efeb]/12" />
                        )}
                      </div>

                      <div className="pt-1.5 border-t border-[#f2efeb]/10 flex items-center justify-between font-mono-tabular text-[11px]">
                        <span className={isActiveMonth ? 'text-[#fdba74] font-bold' : 'text-[#f2efeb]/70'}>
                          {Number(m.month)}월
                        </span>
                        {m.plt > 0 && (
                          <span className="text-[10px] text-[#f2efeb]/45 tabular-nums">
                            {m.plt}P
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedMonthSummary && (
                <div className="bg-[#111113] border border-[#fdba74]/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="font-mono-tabular tabular-nums flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="font-bold text-[#fdba74]">
                      {selectedYear === '전체' ? '전체 년도' : `${selectedYear}년`} {Number(selectedMonthSummary.month)}월 배차 대수 상세
                    </span>
                    <span className="text-[#f2efeb]">
                      총 <strong>{selectedMonthSummary.vehicles}</strong>대 ({selectedMonthSummary.total}건)
                    </span>
                    <span className="text-[#27c96d]">완료 {selectedMonthSummary.completedVehicles}대</span>
                    <span className="text-amber-400">대기·기타 {selectedMonthSummary.pendingVehicles}대</span>
                    <span className="text-[#fdba74]">취소 {selectedMonthSummary.cancelledVehicles}대</span>
                    <span className="text-[#f2efeb]/70">
                      합차 {selectedMonthSummary.consolidated}건 · 절감 {selectedMonthSummary.downsized}건 · {selectedMonthSummary.plt} PLT · {(selectedMonthSummary.weightKg / 1000).toFixed(1)}t
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onJumpToLedger(selectedYear, selectedMonthSummary.month)}
                    className="inline-flex items-center gap-1 font-mono-tabular text-[11px] font-bold text-[#fdba74] hover:underline whitespace-nowrap shrink-0"
                  >
                    이 월 배차 내역 보기
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Middle Grid: Yearly Comparison Table + Tonnage/Body/Loading Distribution */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Yearly Cumulative Comparison */}
            <section className="xl:col-span-7 bg-[#1c1c1f] border border-[#f2efeb]/15 overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 bg-[#111113] border-b border-[#f2efeb]/15 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#f2efeb]">
                  년도별 누적 실적 비교
                </h3>
                <span className="font-mono-tabular text-[11px] text-[#f2efeb]/55">
                  행 클릭 시 해당 년도 필터 적용
                </span>
              </div>
              <div className="overflow-x-auto flex-1">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#f2efeb]/15 bg-[#111113]/60 font-mono-tabular text-[11px] text-[#f2efeb]/65">
                      <th className="py-2.5 px-4 font-bold">년도</th>
                      <th className="py-2.5 px-3 text-right font-bold">건수</th>
                      <th className="py-2.5 px-3 text-right font-bold">차량</th>
                      <th className="py-2.5 px-3 text-right font-bold">완료</th>
                      <th className="py-2.5 px-3 text-right font-bold">대기</th>
                      <th className="py-2.5 px-3 text-right font-bold">취소</th>
                      <th className="py-2.5 px-3 text-right font-bold">절감·합차</th>
                      <th className="py-2.5 px-3 text-right font-bold">PLT</th>
                      <th className="py-2.5 px-4 text-right font-bold">중량(t)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f2efeb]/10 font-mono-tabular tabular-nums">
                    {yearlyStats.map((row) => {
                      const isSelected = selectedYear === row.year;
                      return (
                        <tr
                          key={row.year}
                          onClick={() => {
                            onChangeYear(isSelected ? '전체' : row.year);
                            if (row.year === '미지정') onChangeMonth('전체');
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#fdba74]/15 text-[#f2efeb]'
                              : 'hover:bg-[#111113]/70 text-[#f2efeb]/85'
                          }`}
                        >
                          <td className="py-2.5 px-4 font-bold">
                            <span className={isSelected ? 'text-[#fdba74]' : 'text-[#f2efeb]'}>
                              {row.year === '미지정' ? '날짜 미지정' : `${row.year}년`}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold">{row.total}</td>
                          <td className="py-2.5 px-3 text-right">{row.vehicles}</td>
                          <td className="py-2.5 px-3 text-right text-[#27c96d]">{row.completed}</td>
                          <td className="py-2.5 px-3 text-right text-amber-400">{row.pending}</td>
                          <td className="py-2.5 px-3 text-right text-[#fdba74]">{row.cancelled}</td>
                          <td className="py-2.5 px-3 text-right font-bold text-[#fdba74]">
                            {row.savingsOrConsolidated}
                          </td>
                          <td className="py-2.5 px-3 text-right">{row.plt.toLocaleString('ko-KR')}</td>
                          <td className="py-2.5 px-4 text-right text-[#f2efeb]/70">
                            {(row.weightKg / 1000).toFixed(1)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Tonnage & Vehicle Body Type Breakdown */}
            <section className="xl:col-span-5 bg-[#1c1c1f] border border-[#f2efeb]/15 flex flex-col">
              <div className="px-5 py-3.5 bg-[#111113] border-b border-[#f2efeb]/15 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#f2efeb]">
                  톤수·차종 분포
                </h3>
                <span className="font-mono-tabular text-[11px] text-[#f2efeb]/55">
                  {activePeriodLabel}
                </span>
              </div>

              <div className="p-5 space-y-5 flex-1">
                <div className="space-y-2.5">
                  <div className="font-mono-tabular text-[10px] tracking-[0.12em] text-[#f2efeb]/60">
                    요청 톤수별 배차 대수
                  </div>
                  <div className="space-y-2">
                    {vehicleBreakdown.tonnageRows.map((row) => {
                      const pct = Math.round((row.vehicles / vehicleBreakdown.maxTonnage) * 100);
                      const share =
                        kpiStats.totalVehicles > 0
                          ? Math.round((row.vehicles / kpiStats.totalVehicles) * 100)
                          : 0;
                      return (
                        <div key={row.label} className="grid grid-cols-[72px_1fr_68px] items-center gap-3 text-xs">
                          <span className="font-mono-tabular font-bold text-[#f2efeb]/85 truncate">
                            {row.label}
                          </span>
                          <div className="h-2.5 bg-[#111113] border border-[#f2efeb]/12 overflow-hidden">
                            <div
                              className="h-full bg-[#fdba74]"
                              style={{ width: `${row.vehicles > 0 ? Math.max(4, pct) : 0}%` }}
                            />
                          </div>
                          <span className="font-mono-tabular text-[11px] text-right text-[#f2efeb]/75 tabular-nums">
                            {row.vehicles}대 ({share}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-4 border-t border-[#f2efeb]/12 space-y-2">
                  <div className="font-mono-tabular text-[10px] tracking-[0.12em] text-[#f2efeb]/60">
                    차종 비중 (배차 대수)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {vehicleBreakdown.bodyRows.map((row) => {
                      const share =
                        kpiStats.totalVehicles > 0
                          ? Math.round((row.vehicles / kpiStats.totalVehicles) * 100)
                          : 0;
                      return (
                        <div
                          key={row.label}
                          className="flex items-center justify-between text-xs bg-[#111113] border border-[#f2efeb]/12 px-2.5 py-1.5 font-mono-tabular tabular-nums"
                        >
                          <span className="text-[#f2efeb]/85">{row.label}</span>
                          <span className="font-bold text-[#f2efeb]">
                            {row.vehicles}대 <span className="text-[#f2efeb]/50">({share}%)</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Bottom Grid: Requesters / Item Categories / Top Routes */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Requesters */}
            <section className="bg-[#1c1c1f] border border-[#f2efeb]/15 overflow-hidden">
              <div className="px-4 py-3 bg-[#111113] border-b border-[#f2efeb]/15 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#f2efeb]">요청자별 배차 실적</h3>
                <span className="font-mono-tabular text-[10px] text-[#f2efeb]/50">TOP 8</span>
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#f2efeb]/12 font-mono-tabular text-[11px] text-[#f2efeb]/60">
                    <th className="py-2 px-4 text-left font-bold">요청자</th>
                    <th className="py-2 px-2.5 text-right font-bold">건수</th>
                    <th className="py-2 px-2.5 text-right font-bold">차량</th>
                    <th className="py-2 px-2.5 text-right font-bold">완료</th>
                    <th className="py-2 px-4 text-right font-bold">절감·합차</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f2efeb]/10 font-mono-tabular tabular-nums">
                  {dimensionBreakdowns.requesters.map((item) => (
                    <tr key={item.name} className="hover:bg-[#111113]/60">
                      <td className="py-2 px-4 font-sans font-semibold text-[#f2efeb] truncate max-w-[130px]">
                        {item.name}
                      </td>
                      <td className="py-2 px-2.5 text-right font-bold text-[#f2efeb]">{item.count}</td>
                      <td className="py-2 px-2.5 text-right text-[#f2efeb]/75">{item.vehicles}</td>
                      <td className="py-2 px-2.5 text-right text-[#27c96d]">{item.completed}</td>
                      <td className="py-2 px-4 text-right text-[#fdba74]">{item.optimized}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Item Categories */}
            <section className="bg-[#1c1c1f] border border-[#f2efeb]/15 overflow-hidden">
              <div className="px-4 py-3 bg-[#111113] border-b border-[#f2efeb]/15 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#f2efeb]">품목구분별 물량 통계</h3>
                <span className="font-mono-tabular text-[10px] text-[#f2efeb]/50">PLT / 중량</span>
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#f2efeb]/12 font-mono-tabular text-[11px] text-[#f2efeb]/60">
                    <th className="py-2 px-4 text-left font-bold">품목구분</th>
                    <th className="py-2 px-2.5 text-right font-bold">건수</th>
                    <th className="py-2 px-2.5 text-right font-bold">PLT</th>
                    <th className="py-2 px-4 text-right font-bold">총 중량(kg)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f2efeb]/10 font-mono-tabular tabular-nums">
                  {dimensionBreakdowns.categories.map((item) => (
                    <tr key={item.name} className="hover:bg-[#111113]/60">
                      <td className="py-2 px-4 font-sans font-semibold text-[#f2efeb] truncate max-w-[130px]">
                        {item.name}
                      </td>
                      <td className="py-2 px-2.5 text-right font-bold text-[#f2efeb]">{item.count}</td>
                      <td className="py-2 px-2.5 text-right text-amber-400">
                        {item.plt.toLocaleString('ko-KR')}
                      </td>
                      <td className="py-2 px-4 text-right text-[#f2efeb]/75">
                        {item.weightKg.toLocaleString('ko-KR')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Top Routes */}
            <section className="bg-[#1c1c1f] border border-[#f2efeb]/15 overflow-hidden">
              <div className="px-4 py-3 bg-[#111113] border-b border-[#f2efeb]/15 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#f2efeb]">주요 운송 노선 TOP 8</h3>
                <span className="font-mono-tabular text-[10px] text-[#f2efeb]/50">출발 → 도착</span>
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#f2efeb]/12 font-mono-tabular text-[11px] text-[#f2efeb]/60">
                    <th className="py-2 px-4 text-left font-bold">구간</th>
                    <th className="py-2 px-2.5 text-right font-bold">건수</th>
                    <th className="py-2 px-2.5 text-right font-bold">차량</th>
                    <th className="py-2 px-4 text-right font-bold">합차</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f2efeb]/10 font-mono-tabular tabular-nums">
                  {dimensionBreakdowns.routes.map((item) => (
                    <tr key={item.route} className="hover:bg-[#111113]/60">
                      <td className="py-2 px-4 font-sans font-medium text-[#f2efeb] truncate max-w-[180px]" title={item.route}>
                        {item.route}
                      </td>
                      <td className="py-2 px-2.5 text-right font-bold text-[#f2efeb]">{item.count}</td>
                      <td className="py-2 px-2.5 text-right text-[#f2efeb]/75">{item.vehicles}</td>
                      <td className="py-2 px-4 text-right text-[#27c96d]">{item.consolidated}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
