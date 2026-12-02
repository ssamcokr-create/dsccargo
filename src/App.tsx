/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, KeyRound, Lock, Plus, RotateCcw } from 'lucide-react';
import { AccessGate } from './components/AccessGate';
import { DispatchLedgerTable } from './components/DispatchLedgerTable';
import { DispatchRequestModal, type PresetPatchPayload } from './components/DispatchRequestModal';
import { KakaoAndBatchView } from './components/KakaoAndBatchView';
import { PasswordSettingsModal } from './components/PasswordSettingsModal';
import { StandardCriteriaView } from './components/StandardCriteriaView';
import {
  DEFAULT_BODY_TYPES,
  DEFAULT_CATEGORIES,
  DEFAULT_ITEM_NAME_LABEL,
  DEFAULT_NOTES_LABEL,
  DEFAULT_REQUESTERS,
  KNOWN_LOCATIONS,
  TONNAGE_ORDER,
} from './data/standards';
import { DispatchEntry, DispatchStatus } from './types/dispatch';
import {
  calculateRecommendedTonnage,
  detectRouteOverlaps,
  exportDispatchesToCsv,
  renumberDispatchesByMonth,
} from './utils/dispatchEngine';

type ActiveView = 'ledger' | 'standards' | 'kakao_batch';

function getCurrentSopPhase(): { stage: string; timeInfo: string } {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  if (mins < 15 * 60) {
    const rem = 15 * 60 - mins;
    const h = Math.floor(rem / 60);
    const m = rem % 60;
    return {
      stage: '1단계: 요청 접수 중',
      timeInfo: `15:00 마감까지 ${h}시간 ${m}분`,
    };
  }
  if (mins < 16 * 60) {
    return { stage: '2단계: 취합·검증', timeInfo: '15:00 ~ 16:00 검증 구간' };
  }
  if (mins < 16 * 60 + 30) {
    return { stage: '3단계: 일괄 발주', timeInfo: '16:00 ~ 16:30 발주 구간' };
  }
  return { stage: '4단계: 긴급 예외 구간', timeInfo: '16:30 이후 (파트장/팀장 승인)' };
}

export default function App() {
  // Session token is held strictly in JS/React memory (never in localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authInitialized, setAuthInitialized] = useState<boolean>(true);
  const [envManagedPassword, setEnvManagedPassword] = useState<boolean>(false);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(true);

  const [entries, setEntries] = useState<DispatchEntry[]>([]);
  const [requesterPresets, setRequesterPresets] = useState<string[]>(DEFAULT_REQUESTERS);
  const [originManagerPresets, setOriginManagerPresets] = useState<string[]>(DEFAULT_REQUESTERS);
  const [waypointManagerPresets, setWaypointManagerPresets] = useState<string[]>(DEFAULT_REQUESTERS);
  const [destinationManagerPresets, setDestinationManagerPresets] = useState<string[]>(DEFAULT_REQUESTERS);
  const [locationPresets, setLocationPresets] = useState<string[]>(KNOWN_LOCATIONS);
  const [categoryPresets, setCategoryPresets] = useState<string[]>(DEFAULT_CATEGORIES);
  const [tonnagePresets, setTonnagePresets] = useState<string[]>(TONNAGE_ORDER);
  const [bodyTypePresets, setBodyTypePresets] = useState<string[]>(DEFAULT_BODY_TYPES);
  const [notesLabel, setNotesLabel] = useState<string>(DEFAULT_NOTES_LABEL);
  const [itemNameLabel, setItemNameLabel] = useState<string>(DEFAULT_ITEM_NAME_LABEL);
  const [loadingEntries, setLoadingEntries] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string>('');

  const [activeView, setActiveView] = useState<ActiveView>('ledger');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<DispatchEntry | null>(null);
  const [selectedEntryForKakao, setSelectedEntryForKakao] = useState<DispatchEntry | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [sopPhase, setSopPhase] = useState(getCurrentSopPhase);

  const checkAuthStatus = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const res = await fetch('/api/auth/status');
      const data = await res.json();
      setAuthInitialized(Boolean(data.initialized));
      setEnvManagedPassword(Boolean(data.envManaged));
      if (!data.authenticated) {
        setAuthToken(null);
      }
    } catch {
      setApiError('서버 상태를 확인하지 못했습니다.');
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  useEffect(() => {
    const timer = setInterval(() => setSopPhase(getCurrentSopPhase()), 60000);
    return () => clearInterval(timer);
  }, []);

  const authorizedFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      if (!authToken) {
        throw new Error('UNAUTHENTICATED');
      }
      const headers = new Headers(options.headers || {});
      headers.set('Authorization', `Bearer ${authToken}`);
      if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...options, headers });
      if (res.status === 401) {
        setAuthToken(null);
        setAuthInitialized(true);
        throw new Error('인증이 만료되었거나 비밀번호가 변경되었습니다. 다시 로그인해 주세요.');
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || '요청 처리 중 오류가 발생했습니다.');
      }
      return data;
    },
    [authToken]
  );

  const loadDispatches = useCallback(async () => {
    if (!authToken) return;
    setLoadingEntries(true);
    setApiError('');
    try {
      const [dispatchData, presetsData] = await Promise.all([
        authorizedFetch('/api/dispatches'),
        authorizedFetch('/api/presets'),
      ]);
      if (Array.isArray(dispatchData.entries)) {
        setEntries(renumberDispatchesByMonth(dispatchData.entries));
      }
      if (Array.isArray(presetsData.requesters)) {
        setRequesterPresets(presetsData.requesters);
        setOriginManagerPresets(presetsData.requesters);
        setWaypointManagerPresets(presetsData.requesters);
        setDestinationManagerPresets(presetsData.requesters);
      }
      if (Array.isArray(presetsData.locations)) {
        setLocationPresets(presetsData.locations);
      }
      if (Array.isArray(presetsData.categories)) {
        setCategoryPresets(presetsData.categories);
      }
      if (Array.isArray(presetsData.tonnages)) {
        setTonnagePresets(presetsData.tonnages);
      }
      if (Array.isArray(presetsData.bodyTypes)) {
        setBodyTypePresets(presetsData.bodyTypes);
      }
      if (typeof presetsData.notesLabel === 'string' && presetsData.notesLabel.trim()) {
        setNotesLabel(presetsData.notesLabel);
      }
      if (typeof presetsData.itemNameLabel === 'string' && presetsData.itemNameLabel.trim()) {
        setItemNameLabel(presetsData.itemNameLabel);
      }
    } catch (err) {
      if (err instanceof Error && err.message !== 'UNAUTHENTICATED') {
        setApiError(err.message);
      }
    } finally {
      setLoadingEntries(false);
    }
  }, [authToken, authorizedFetch]);

  const handleUpdatePresets = useCallback(
    async (patch: PresetPatchPayload) => {
      setApiError('');
      try {
        const result = await authorizedFetch('/api/presets', {
          method: 'PUT',
          body: JSON.stringify(patch),
        });
        if (Array.isArray(result.requesters)) {
          setRequesterPresets(result.requesters);
          setOriginManagerPresets(result.requesters);
          setWaypointManagerPresets(result.requesters);
          setDestinationManagerPresets(result.requesters);
        }
        if (Array.isArray(result.locations)) {
          setLocationPresets(result.locations);
        }
        if (Array.isArray(result.categories)) {
          setCategoryPresets(result.categories);
        }
        if (Array.isArray(result.tonnages)) {
          setTonnagePresets(result.tonnages);
        }
        if (Array.isArray(result.bodyTypes)) {
          setBodyTypePresets(result.bodyTypes);
        }
        if (typeof result.notesLabel === 'string' && result.notesLabel.trim()) {
          setNotesLabel(result.notesLabel);
        }
        if (typeof result.itemNameLabel === 'string' && result.itemNameLabel.trim()) {
          setItemNameLabel(result.itemNameLabel);
        }
      } catch (err) {
        if (err instanceof Error) setApiError(err.message);
      }
    },
    [authorizedFetch]
  );

  useEffect(() => {
    if (authToken) {
      void loadDispatches();
    } else {
      setEntries([]);
    }
  }, [authToken, loadDispatches]);

  const handleAuthenticated = (token: string, envManaged: boolean) => {
    setAuthToken(token);
    setAuthInitialized(true);
    setEnvManagedPassword(envManaged);
    setApiError('');
  };

  const handleLogout = async () => {
    try {
      if (authToken) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` },
        });
      }
    } catch {
      // Ignore logout network failures
    } finally {
      setAuthToken(null);
      setEntries([]);
      setIsPasswordModalOpen(false);
      setIsModalOpen(false);
    }
  };

  const overlapMap = useMemo(() => detectRouteOverlaps(entries), [entries]);

  const summary = useMemo(() => {
    let downsizedCount = 0;
    let consolidatedCount = 0;
    let overlapWarningCount = 0;
    let pendingCount = 0;

    for (const entry of entries) {
      const rec = calculateRecommendedTonnage(
        entry.pltCount,
        entry.jigSpec,
        entry.totalWeightKg,
        entry.loadingMethod,
        entry.itemName,
        entry.jigQty ?? 1
      );
      const reqIdx = TONNAGE_ORDER.indexOf(entry.requestedTonnage as (typeof TONNAGE_ORDER)[number]);
      const recIdx = TONNAGE_ORDER.indexOf(rec.recommendedTonnage);

      if (entry.confirmedTonnage.startsWith('합차')) {
        consolidatedCount += 1;
      } else if (
        reqIdx !== -1 &&
        reqIdx > recIdx &&
        entry.confirmedTonnage !== '검증대기' &&
        !entry.confirmedTonnage.startsWith(entry.requestedTonnage)
      ) {
        downsizedCount += 1;
      }

      if (entry.confirmedTonnage === '검증대기') {
        pendingCount += 1;
      }

      const ov = overlapMap[entry.id];
      if (ov && (ov.status === '합차권장' || ov.status === '중복주의')) {
        overlapWarningCount += 1;
      }
    }

    return {
      total: entries.length,
      downsizedCount,
      consolidatedCount,
      overlapWarningCount,
      pendingCount,
    };
  }, [entries, overlapMap]);

  const handleSaveEntry = async (data: Omit<DispatchEntry, 'id' | 'no'>, existingId?: string) => {
    setApiError('');
    try {
      const result = existingId
        ? await authorizedFetch(`/api/dispatches/${encodeURIComponent(existingId)}`, {
            method: 'PUT',
            body: JSON.stringify(data),
          })
        : await authorizedFetch('/api/dispatches', {
            method: 'POST',
            body: JSON.stringify(data),
          });
      if (Array.isArray(result.entries)) {
        setEntries(renumberDispatchesByMonth(result.entries));
      }
      setEditingEntry(null);
    } catch (err) {
      if (err instanceof Error) setApiError(err.message);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    setApiError('');
    try {
      const result = await authorizedFetch(`/api/dispatches/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (Array.isArray(result.entries)) {
        setEntries(renumberDispatchesByMonth(result.entries));
      }
    } catch (err) {
      if (err instanceof Error) setApiError(err.message);
    }
  };

  const handleUpdateConfirmedTonnage = async (
    id: string,
    confirmed: string,
    noteAppend?: string
  ) => {
    setApiError('');
    try {
      const result = await authorizedFetch(`/api/dispatches/${encodeURIComponent(id)}/confirmed`, {
        method: 'PATCH',
        body: JSON.stringify({ confirmedTonnage: confirmed, noteAppend }),
      });
      if (Array.isArray(result.entries)) {
        setEntries(renumberDispatchesByMonth(result.entries));
      }
    } catch (err) {
      if (err instanceof Error) setApiError(err.message);
    }
  };

  const handleUpdateDispatchStatus = async (id: string, dispatchStatus: DispatchStatus) => {
    setApiError('');
    try {
      const result = await authorizedFetch(`/api/dispatches/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ dispatchStatus }),
      });
      if (Array.isArray(result.entries)) {
        setEntries(renumberDispatchesByMonth(result.entries));
      }
    } catch (err) {
      if (err instanceof Error) setApiError(err.message);
    }
  };

  const handleConsolidate = async (
    id: string,
    anchorEntry: DispatchEntry,
    combinedNote: string
  ) => {
    setApiError('');
    try {
      const result = await authorizedFetch(
        `/api/dispatches/${encodeURIComponent(id)}/consolidate`,
        {
          method: 'POST',
          body: JSON.stringify({ anchorId: anchorEntry.id, combinedNote }),
        }
      );
      if (Array.isArray(result.entries)) {
        setEntries(renumberDispatchesByMonth(result.entries));
      }
    } catch (err) {
      if (err instanceof Error) setApiError(err.message);
    }
  };

  const handleResetSamples = async () => {
    setApiError('');
    try {
      const result = await authorizedFetch('/api/dispatches/reset', {
        method: 'POST',
      });
      if (Array.isArray(result.entries)) {
        setEntries(renumberDispatchesByMonth(result.entries));
      }
      setConfirmReset(false);
    } catch (err) {
      if (err instanceof Error) setApiError(err.message);
    }
  };

  const handleOpenNewModal = () => {
    setEditingEntry(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (entry: DispatchEntry) => {
    setEditingEntry(entry);
    setIsModalOpen(true);
  };

  const handleOpenKakaoCopy = (entry: DispatchEntry) => {
    setSelectedEntryForKakao(entry);
    setActiveView('kakao_batch');
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-xs text-slate-500">
        접속 보안 상태를 확인하고 있습니다...
      </div>
    );
  }

  if (!authToken) {
    return (
      <AccessGate
        initialized={authInitialized}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* 3-Zone Top Navigation Bar */}
      <header className="bg-white border-b border-slate-200 md:sticky md:top-0 z-30">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between gap-4 md:gap-8 h-14 md:h-16">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveView('ledger');
              }}
              className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              선행기술팀 용차 배차 관리대장
            </a>

            <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
              <button
                type="button"
                onClick={() => setActiveView('ledger')}
                className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeView === 'ledger'
                    ? 'border-blue-900 text-blue-950 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                배차 관리대장
              </button>
              <button
                type="button"
                onClick={() => setActiveView('standards')}
                className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeView === 'standards'
                    ? 'border-blue-900 text-blue-950 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                표준 적재 기준·SOP
              </button>
              <button
                type="button"
                onClick={() => setActiveView('kakao_batch')}
                className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeView === 'kakao_batch'
                    ? 'border-blue-900 text-blue-950 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                단톡방 양식·일괄발주
              </button>
            </nav>

            <div className="shrink-0">
              <button
                type="button"
                onClick={handleOpenNewModal}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1e3a8a] rounded-lg hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">신규 배차 요청</span>
                <span className="sm:hidden">배차 요청</span>
              </button>
            </div>
          </div>

          {/* Mobile Secondary Navigation Row (< md) */}
          <nav className="md:hidden grid grid-cols-3 border-t border-slate-100 -mx-4 px-2 text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveView('ledger')}
              className={`py-2.5 text-center border-b-2 transition-colors whitespace-nowrap ${
                activeView === 'ledger'
                  ? 'border-blue-900 text-blue-950 font-semibold'
                  : 'border-transparent text-slate-600'
              }`}
            >
              배차 관리대장
            </button>
            <button
              type="button"
              onClick={() => setActiveView('standards')}
              className={`py-2.5 text-center border-b-2 transition-colors whitespace-nowrap ${
                activeView === 'standards'
                  ? 'border-blue-900 text-blue-950 font-semibold'
                  : 'border-transparent text-slate-600'
              }`}
            >
              적재 기준·SOP
            </button>
            <button
              type="button"
              onClick={() => setActiveView('kakao_batch')}
              className={`py-2.5 text-center border-b-2 transition-colors whitespace-nowrap ${
                activeView === 'kakao_batch'
                  ? 'border-blue-900 text-blue-950 font-semibold'
                  : 'border-transparent text-slate-600'
              }`}
            >
              양식·일괄발주
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content Container */}
      <main id="top" className="flex-1 max-w-[1600px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
        {/* Operational Rules Strip & Utility Actions */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-[#eef2ff] border border-blue-200/80 rounded-lg px-3.5 sm:px-4 py-3">
          <p className="text-xs text-slate-700 font-medium leading-relaxed">
            ※ 운영 기준: 익일 배차는 전일 <span className="font-bold text-slate-900">15:00</span>까지 [배차요청방] 취합 마감
            <span className="mx-2 text-slate-400" aria-hidden="true">|</span>
            1100×1100 PLT 및 지그 규격 필수 기재
            <span className="mx-2 text-slate-400" aria-hidden="true">|</span>
            동일 상·하차지 ±1일 중복 자동 감지 (4 PLT 이하 5톤 요청 금지)
          </p>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsPasswordModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5" />
              비밀번호 설정
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              잠금
            </button>

            <button
              type="button"
              onClick={() => exportDispatchesToCsv(entries, overlapMap)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              엑셀(CSV) 내보내기
            </button>

            {confirmReset ? (
              <div className="inline-flex items-center gap-1.5 bg-white border border-red-200 rounded px-2.5 py-1 text-xs">
                <span className="text-red-700 font-medium">초기화할까요?</span>
                <button
                  type="button"
                  onClick={handleResetSamples}
                  className="px-2 py-0.5 rounded bg-red-600 text-white font-semibold hover:bg-red-700"
                >
                  확인
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200"
                >
                  취소
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                예시 대장 복원
              </button>
            )}
          </div>
        </div>

        {apiError && (
          <div className="bg-red-50 border border-red-200 text-red-800 text-xs font-medium rounded-lg px-4 py-2.5 flex items-center justify-between gap-3">
            <span>{apiError}</span>
            <button
              type="button"
              onClick={() => setApiError('')}
              className="text-red-700 underline shrink-0"
            >
              닫기
            </button>
          </div>
        )}

        {/* 4-Column Operational KPI Strip */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">총 배차 관리 건수</div>
            <div className="mt-1 sm:mt-1.5 flex flex-wrap items-baseline justify-between gap-1">
              <span className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {summary.total}건
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500 tabular-nums">
                {loadingEntries
                  ? 'SQLite 불러오는 중...'
                  : summary.pendingCount > 0
                    ? `검증대기 ${summary.pendingCount}건`
                    : '전건 검증 반영'}
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">적정 톤수 하향 절감</div>
            <div className="mt-1 sm:mt-1.5 flex flex-wrap items-baseline justify-between gap-1">
              <span className="text-xl sm:text-2xl font-bold text-blue-900 tabular-nums">
                {summary.downsizedCount}건
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500">표준 적재 검증</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">±1일 동일 노선 합차</div>
            <div className="mt-1 sm:mt-1.5 flex flex-wrap items-baseline justify-between gap-1">
              <span className="text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums">
                합차 {summary.consolidatedCount}건
              </span>
              <span
                className={`text-[11px] sm:text-xs font-medium tabular-nums ${
                  summary.overlapWarningCount > 0 ? 'text-amber-700' : 'text-slate-500'
                }`}
              >
                {summary.overlapWarningCount > 0
                  ? `합차 검토 ${summary.overlapWarningCount}건`
                  : '중복 없음'}
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500">일일 배차 SOP 구간</div>
            <div className="mt-1 sm:mt-1.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-0.5 sm:gap-2">
              <span className="text-sm sm:text-base font-bold text-slate-900 truncate">{sopPhase.stage}</span>
              <span className="text-[11px] sm:text-xs text-slate-500 tabular-nums whitespace-nowrap">
                {sopPhase.timeInfo}
              </span>
            </div>
          </div>
        </div>

        {/* Active View Content */}
        {activeView === 'ledger' && (
          <DispatchLedgerTable
            entries={entries}
            overlapMap={overlapMap}
            notesLabel={notesLabel}
            itemNameLabel={itemNameLabel}
            categoryOptions={categoryPresets}
            onEdit={handleOpenEditModal}
            onDelete={handleDeleteEntry}
            onUpdateConfirmedTonnage={handleUpdateConfirmedTonnage}
            onUpdateDispatchStatus={handleUpdateDispatchStatus}
            onConsolidate={handleConsolidate}
            onOpenKakaoCopy={handleOpenKakaoCopy}
          />
        )}

        {activeView === 'standards' && <StandardCriteriaView />}

        {activeView === 'kakao_batch' && (
          <KakaoAndBatchView
            entries={entries}
            selectedEntryForKakao={selectedEntryForKakao}
          />
        )}
      </main>

      {/* Create / Edit & Live Load Verification Modal */}
      <DispatchRequestModal
        isOpen={isModalOpen}
        editingEntry={editingEntry}
        existingEntries={entries}
        requesterPresets={requesterPresets}
        originManagerPresets={originManagerPresets}
        waypointManagerPresets={waypointManagerPresets}
        destinationManagerPresets={destinationManagerPresets}
        locationPresets={locationPresets}
        categoryPresets={categoryPresets}
        tonnagePresets={tonnagePresets}
        bodyTypePresets={bodyTypePresets}
        notesLabel={notesLabel}
        itemNameLabel={itemNameLabel}
        onUpdatePresets={handleUpdatePresets}
        onClose={() => {
          setIsModalOpen(false);
          setEditingEntry(null);
        }}
        onSave={handleSaveEntry}
      />

      {/* User Access Password Settings Modal */}
      <PasswordSettingsModal
        isOpen={isPasswordModalOpen}
        authToken={authToken}
        envManaged={envManagedPassword}
        onClose={() => setIsPasswordModalOpen(false)}
        onLogout={handleLogout}
      />
    </div>
  );
}
