/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DatabaseBackup, Download, KeyRound, Lock, Plus, RotateCcw } from 'lucide-react';
import { AccessGate, type SessionAuthMeta } from './components/AccessGate';
import { BackupRestoreModal, type RestoreBackupPayload } from './components/BackupRestoreModal';
import { DispatchLedgerTable } from './components/DispatchLedgerTable';
import { DispatchRequestModal, type PresetPatchPayload } from './components/DispatchRequestModal';
import { KakaoAndBatchView } from './components/KakaoAndBatchView';
import { PasswordSettingsModal } from './components/PasswordSettingsModal';
import { SessionConfirmModal } from './components/SessionConfirmModal';
import { StandardCriteriaView } from './components/StandardCriteriaView';
import {
  DEFAULT_BODY_TYPES,
  DEFAULT_CATEGORIES,
  DEFAULT_ITEM_NAME_LABEL,
  DEFAULT_NOTES_LABEL,
  DEFAULT_REQUESTERS,
  DEFAULT_SITE_MANAGERS,
  KNOWN_LOCATIONS,
  TONNAGE_ORDER,
} from './data/standards';
import { DispatchEntry, DispatchStatus } from './types/dispatch';
import {
  calculateRecommendedTonnage,
  detectRouteOverlaps,
  exportDispatchesToCsv,
  renumberDispatchesByMonth,
  resolveTonnageClass,
} from './utils/dispatchEngine';

type ActiveView = 'ledger' | 'standards' | 'kakao_batch';

const DEFAULT_SESSION_PROMPT_MS = 15 * 60 * 1000;
const DEFAULT_SESSION_GRACE_MS = 2 * 60 * 1000;

interface SessionTimingState {
  cycleStartedAt: number;
  promptAfterMs: number;
  graceMs: number;
  expiresAt: number;
}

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
  const [authNotice, setAuthNotice] = useState<string>('');
  const [sessionTiming, setSessionTiming] = useState<SessionTimingState | null>(null);
  const [showSessionPrompt, setShowSessionPrompt] = useState<boolean>(false);
  const [sessionRemainingSec, setSessionRemainingSec] = useState<number>(120);
  const [extendingSession, setExtendingSession] = useState<boolean>(false);
  const [sessionPromptError, setSessionPromptError] = useState<string>('');
  const wsRef = useRef<WebSocket | null>(null);

  const [entries, setEntries] = useState<DispatchEntry[]>([]);
  const [requesterPresets, setRequesterPresets] = useState<string[]>(DEFAULT_REQUESTERS);
  const [originManagerPresets, setOriginManagerPresets] = useState<string[]>(DEFAULT_SITE_MANAGERS);
  const [waypointManagerPresets, setWaypointManagerPresets] = useState<string[]>(DEFAULT_SITE_MANAGERS);
  const [destinationManagerPresets, setDestinationManagerPresets] = useState<string[]>(DEFAULT_SITE_MANAGERS);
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
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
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

  const clearSessionState = useCallback((notice = '') => {
    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'session_cleared');
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }
    setAuthToken(null);
    setSessionTiming(null);
    setShowSessionPrompt(false);
    setSessionPromptError('');
    setEntries([]);
    setIsPasswordModalOpen(false);
    setIsBackupModalOpen(false);
    setIsModalOpen(false);
    setEditingEntry(null);
    if (notice) {
      setAuthNotice(notice);
    }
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
        setAuthInitialized(true);
        clearSessionState('접속 시간이 만료되었거나 비밀번호가 변경되었습니다. 다시 비밀번호를 입력해 주세요.');
        throw new Error('인증이 만료되었거나 비밀번호가 변경되었습니다. 다시 로그인해 주세요.');
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || '요청 처리 중 오류가 발생했습니다.');
      }
      return data;
    },
    [authToken, clearSessionState]
  );

  const applyPresetsData = useCallback((presetsData: Record<string, unknown>) => {
    if (Array.isArray(presetsData.requesters)) {
      setRequesterPresets(presetsData.requesters as string[]);
    }
    const siteManagerList = Array.isArray(presetsData.originManagers)
      ? (presetsData.originManagers as string[])
      : Array.isArray(presetsData.waypointManagers)
        ? (presetsData.waypointManagers as string[])
        : Array.isArray(presetsData.destinationManagers)
          ? (presetsData.destinationManagers as string[])
          : null;
    if (siteManagerList) {
      setOriginManagerPresets(siteManagerList);
      setWaypointManagerPresets(siteManagerList);
      setDestinationManagerPresets(siteManagerList);
    }
    if (Array.isArray(presetsData.locations)) {
      setLocationPresets(presetsData.locations as string[]);
    }
    if (Array.isArray(presetsData.categories)) {
      setCategoryPresets(presetsData.categories as string[]);
    }
    if (Array.isArray(presetsData.tonnages)) {
      setTonnagePresets(presetsData.tonnages as string[]);
    }
    if (Array.isArray(presetsData.bodyTypes)) {
      setBodyTypePresets(presetsData.bodyTypes as string[]);
    }
    if (typeof presetsData.notesLabel === 'string' && presetsData.notesLabel.trim()) {
      setNotesLabel(presetsData.notesLabel);
    }
    if (typeof presetsData.itemNameLabel === 'string' && presetsData.itemNameLabel.trim()) {
      setItemNameLabel(presetsData.itemNameLabel);
    }
  }, []);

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
      applyPresetsData(presetsData as Record<string, unknown>);
    } catch (err) {
      if (err instanceof Error && err.message !== 'UNAUTHENTICATED') {
        setApiError(err.message);
      }
    } finally {
      setLoadingEntries(false);
    }
  }, [authToken, authorizedFetch, applyPresetsData]);

  const handleUpdatePresets = useCallback(
    async (patch: PresetPatchPayload) => {
      setApiError('');
      try {
        const result = await authorizedFetch('/api/presets', {
          method: 'PUT',
          body: JSON.stringify(patch),
        });
        applyPresetsData(result as Record<string, unknown>);
      } catch (err) {
        if (err instanceof Error) setApiError(err.message);
      }
    },
    [authorizedFetch, applyPresetsData]
  );

  useEffect(() => {
    if (authToken) {
      void loadDispatches();
    } else {
      setEntries([]);
    }
  }, [authToken, loadDispatches]);

  // Real-time WebSocket synchronization across all connected users
  useEffect(() => {
    if (!authToken) {
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'unauthenticated');
        } catch {
          // Ignore close errors
        }
        wsRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let reconnectAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close(1000, 'cancelled');
          return;
        }
        reconnectAttempt = 0;
        ws.send(JSON.stringify({ type: 'auth', token: authToken }));
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.type === 'dispatches:sync' && Array.isArray(msg.entries)) {
          setEntries(renumberDispatchesByMonth(msg.entries as DispatchEntry[]));
        } else if (msg.type === 'presets:sync' && msg.presets && typeof msg.presets === 'object') {
          applyPresetsData(msg.presets as Record<string, unknown>);
        } else if (msg.type === 'session:expired' || msg.type === 'auth:error') {
          cancelled = true;
          clearSessionState('접속 시간이 만료되었거나 다른 세션에서 잠금되었습니다. 다시 비밀번호를 입력해 주세요.');
        }
      };

      ws.onclose = (event) => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (cancelled || event.code === 4401) {
          return;
        }
        const delayMs = Math.min(10_000, 1000 * Math.pow(2, reconnectAttempt));
        reconnectAttempt += 1;
        reconnectTimer = setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        // Error will trigger onclose which handles reconnect cleanly
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'cleanup');
        } catch {
          // Ignore close errors
        }
        wsRef.current = null;
      }
    };
  }, [authToken, applyPresetsData, clearSessionState]);

  // 15-minute session elapsed confirmation trigger + tab wake-up check
  useEffect(() => {
    if (!authToken || !sessionTiming || showSessionPrompt) return;

    const evaluateSessionClock = () => {
      const now = Date.now();
      if (now >= sessionTiming.expiresAt) {
        clearSessionState('접속 유지 확인 시간이 초과되어 보안상 자동 잠금되었습니다.');
        return;
      }
      const promptAt = sessionTiming.cycleStartedAt + sessionTiming.promptAfterMs;
      if (now >= promptAt) {
        setSessionRemainingSec(Math.max(1, Math.ceil((sessionTiming.expiresAt - now) / 1000)));
        setSessionPromptError('');
        setShowSessionPrompt(true);
      }
    };

    const now = Date.now();
    const promptAt = sessionTiming.cycleStartedAt + sessionTiming.promptAfterMs;
    const msUntilPrompt = Math.max(0, promptAt - now);
    const promptTimer = setTimeout(evaluateSessionClock, msUntilPrompt);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        evaluateSessionClock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      clearTimeout(promptTimer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [authToken, sessionTiming, showSessionPrompt, clearSessionState]);

  // Live grace countdown while the 15-minute confirmation modal is open
  useEffect(() => {
    if (!authToken || !sessionTiming || !showSessionPrompt) return;

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((sessionTiming.expiresAt - Date.now()) / 1000));
      setSessionRemainingSec(remaining);
      if (remaining <= 0) {
        clearSessionState('접속 유지 확인 시간이 초과되어 보안상 자동 잠금되었습니다.');
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [authToken, sessionTiming, showSessionPrompt, clearSessionState]);

  const handleAuthenticated = (token: string, envManaged: boolean, meta?: SessionAuthMeta) => {
    const now = Date.now();
    const promptAfterMs = meta?.promptAfterMs ?? DEFAULT_SESSION_PROMPT_MS;
    const graceMs = meta?.graceMs ?? DEFAULT_SESSION_GRACE_MS;
    const expiresAt = meta?.expiresAt ?? now + promptAfterMs + graceMs;

    setAuthToken(token);
    setAuthInitialized(true);
    setEnvManagedPassword(envManaged);
    setAuthNotice('');
    setApiError('');
    setShowSessionPrompt(false);
    setSessionPromptError('');
    setSessionTiming({
      cycleStartedAt: now,
      promptAfterMs,
      graceMs,
      expiresAt,
    });
  };

  const handleLogout = useCallback(async () => {
    const tokenToRevoke = authToken;
    clearSessionState();
    try {
      if (tokenToRevoke) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
        });
      }
    } catch {
      // Ignore logout network failures
    }
  }, [authToken, clearSessionState]);

  const handleExtendSession = async () => {
    if (!authToken || extendingSession) return;
    setExtendingSession(true);
    setSessionPromptError('');
    try {
      const res = await fetch('/api/auth/extend', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        clearSessionState('접속 시간이 이미 만료되어 자동 잠금되었습니다. 다시 비밀번호를 입력해 주세요.');
        return;
      }
      if (!res.ok) {
        setSessionPromptError(data.error || '접속 유지 연장에 실패했습니다.');
        return;
      }
      const now = Date.now();
      const promptAfterMs =
        typeof data.promptAfterMs === 'number' ? data.promptAfterMs : DEFAULT_SESSION_PROMPT_MS;
      const graceMs = typeof data.graceMs === 'number' ? data.graceMs : DEFAULT_SESSION_GRACE_MS;
      const expiresAt =
        typeof data.expiresAt === 'number' ? data.expiresAt : now + promptAfterMs + graceMs;

      setSessionTiming({
        cycleStartedAt: now,
        promptAfterMs,
        graceMs,
        expiresAt,
      });
      setShowSessionPrompt(false);
      setSessionPromptError('');
    } catch {
      setSessionPromptError('서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setExtendingSession(false);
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
      const resolvedReq = resolveTonnageClass(entry.requestedTonnage);
      const reqIdx = resolvedReq ? TONNAGE_ORDER.indexOf(resolvedReq) : -1;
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

  const handleSaveEntry = async (
    data: Omit<DispatchEntry, 'id' | 'no'>,
    existingId?: string
  ): Promise<boolean> => {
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
      return true;
    } catch (err) {
      if (err instanceof Error) setApiError(err.message);
      return false;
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

  const handleExportJsonBackup = async () => {
    const backup = await authorizedFetch('/api/backup');
    const jsonText = JSON.stringify(backup, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `선행기술팀_배차관리대장_백업_${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleRestoreJsonBackup = async (
    payload: RestoreBackupPayload
  ): Promise<{ count: number }> => {
    const result = await authorizedFetch('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (Array.isArray(result.entries)) {
      setEntries(renumberDispatchesByMonth(result.entries));
    }
    if (result.presets && typeof result.presets === 'object') {
      applyPresetsData(result.presets as Record<string, unknown>);
    }
    return { count: typeof result.count === 'number' ? result.count : payload.dispatches.length };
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
        noticeMessage={authNotice}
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

            <button
              type="button"
              onClick={() => setIsBackupModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-blue-300 bg-white text-blue-900 hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
            >
              <DatabaseBackup className="w-3.5 h-3.5" />
              백업·복원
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
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 sm:py-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap">
              총 배차 관리 건수
            </span>
            <div className="flex items-baseline gap-1.5 ml-auto">
              <span className="text-base sm:text-lg font-bold text-slate-900 tabular-nums leading-tight">
                {summary.total}건
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                {loadingEntries
                  ? 'SQLite 불러오는 중...'
                  : summary.pendingCount > 0
                    ? `검증대기 ${summary.pendingCount}건`
                    : '전건 검증 반영'}
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 sm:py-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap">
              적정 톤수 하향 절감
            </span>
            <div className="flex items-baseline gap-1.5 ml-auto">
              <span className="text-base sm:text-lg font-bold text-blue-900 tabular-nums leading-tight">
                {summary.downsizedCount}건
              </span>
              <span className="text-[11px] text-slate-500 whitespace-nowrap">표준 적재 검증</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 sm:py-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap">
              ±1일 동일 노선 합차
            </span>
            <div className="flex items-baseline gap-1.5 ml-auto">
              <span className="text-base sm:text-lg font-bold text-emerald-700 tabular-nums leading-tight">
                합차 {summary.consolidatedCount}건
              </span>
              <span
                className={`text-[11px] font-medium tabular-nums whitespace-nowrap ${
                  summary.overlapWarningCount > 0 ? 'text-amber-700' : 'text-slate-500'
                }`}
              >
                {summary.overlapWarningCount > 0
                  ? `합차 검토 ${summary.overlapWarningCount}건`
                  : '중복 없음'}
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 sm:py-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap">
              일일 배차 SOP 구간
            </span>
            <div className="flex items-baseline gap-1.5 ml-auto min-w-0">
              <span className="text-xs sm:text-[13px] font-bold text-slate-900 truncate leading-tight">
                {sopPhase.stage}
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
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

      {/* 15-Minute Session Keep-Alive Confirmation Popup */}
      <SessionConfirmModal
        isOpen={showSessionPrompt}
        remainingSeconds={sessionRemainingSec}
        extending={extendingSession}
        errorMessage={sessionPromptError}
        onExtend={handleExtendSession}
        onDisconnect={handleLogout}
      />

      {/* JSON Backup & Restore Modal (Redeploy Persistence) */}
      <BackupRestoreModal
        isOpen={isBackupModalOpen}
        currentEntryCount={entries.length}
        onExportBackup={handleExportJsonBackup}
        onRestoreBackup={handleRestoreJsonBackup}
        onClose={() => setIsBackupModalOpen(false)}
      />
    </div>
  );
}
