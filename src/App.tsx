/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, DatabaseBackup, Download, KeyRound, Lock, Plus, RotateCcw, Save } from 'lucide-react';
import { AccessGate, type SessionAuthMeta } from './components/AccessGate';
import { BackupRestoreModal, type RestoreBackupPayload } from './components/BackupRestoreModal';
import { DispatchDashboardView } from './components/DispatchDashboardView';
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
  getDispatchMonthKey,
  renumberDispatchesByMonth,
  resolveTonnageClass,
} from './utils/dispatchEngine';

type ActiveView = 'ledger' | 'dashboard' | 'standards' | 'kakao_batch';

const DEFAULT_SESSION_PROMPT_MS = 15 * 60 * 1000;
const DEFAULT_SESSION_GRACE_MS = 2 * 60 * 1000;
const PERSISTED_BACKUP_KEY = 'dispatch_ledger_persisted_backup_v1';

interface PersistedBackupSnapshot {
  version: number;
  savedAt: string;
  dispatches: DispatchEntry[];
  presets?: Record<string, unknown>;
}

function readPersistedBackup(): PersistedBackupSnapshot | null {
  try {
    const raw = window.localStorage.getItem(PERSISTED_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedBackupSnapshot>;
    if (!parsed || !Array.isArray(parsed.dispatches)) return null;
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      dispatches: parsed.dispatches as DispatchEntry[],
      presets:
        parsed.presets && typeof parsed.presets === 'object' && !Array.isArray(parsed.presets)
          ? parsed.presets
          : undefined,
    };
  } catch {
    return null;
  }
}

function writePersistedBackup(dispatches: DispatchEntry[], presets?: Record<string, unknown>): void {
  try {
    const payload: PersistedBackupSnapshot = {
      version: 1,
      savedAt: new Date().toISOString(),
      dispatches,
      presets,
    };
    window.localStorage.setItem(PERSISTED_BACKUP_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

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
  const [savingAll, setSavingAll] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string>('');
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string>('');
  const autoRestoringRef = useRef<boolean>(false);

  const [activeView, setActiveView] = useState<ActiveView>('ledger');
  const [selectedYear, setSelectedYear] = useState<string>('전체');
  const [selectedMonth, setSelectedMonth] = useState<string>('전체');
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

  const buildPresetsSnapshot = useCallback((): Record<string, unknown> => {
    return {
      requesters: requesterPresets,
      originManagers: originManagerPresets,
      waypointManagers: waypointManagerPresets,
      destinationManagers: destinationManagerPresets,
      locations: locationPresets,
      categories: categoryPresets,
      tonnages: tonnagePresets,
      bodyTypes: bodyTypePresets,
      notesLabel,
      itemNameLabel,
    };
  }, [
    requesterPresets,
    originManagerPresets,
    waypointManagerPresets,
    destinationManagerPresets,
    locationPresets,
    categoryPresets,
    tonnagePresets,
    bodyTypePresets,
    notesLabel,
    itemNameLabel,
  ]);

  const presetsSnapshotRef = useRef<Record<string, unknown>>(buildPresetsSnapshot());
  useEffect(() => {
    presetsSnapshotRef.current = buildPresetsSnapshot();
  }, [buildPresetsSnapshot]);

  const loadDispatches = useCallback(async () => {
    if (!authToken) return;
    setLoadingEntries(true);
    setApiError('');
    try {
      const [dispatchData, presetsData] = await Promise.all([
        authorizedFetch('/api/dispatches'),
        authorizedFetch('/api/presets'),
      ]);
      const persisted = readPersistedBackup();
      if (dispatchData.hasUserChanges === false && persisted && !autoRestoringRef.current) {
        autoRestoringRef.current = true;
        try {
          const restored = await authorizedFetch('/api/backup/restore', {
            method: 'POST',
            body: JSON.stringify({
              dispatches: persisted.dispatches,
              presets: persisted.presets || (presetsData as Record<string, unknown>),
              mode: 'replace',
            }),
          });
          const restoredEntries = Array.isArray(restored.entries)
            ? renumberDispatchesByMonth(restored.entries as DispatchEntry[])
            : renumberDispatchesByMonth(persisted.dispatches);
          const restoredPresets =
            restored.presets && typeof restored.presets === 'object'
              ? (restored.presets as Record<string, unknown>)
              : persisted.presets || (presetsData as Record<string, unknown>);
          setEntries(restoredEntries);
          applyPresetsData(restoredPresets);
          writePersistedBackup(restoredEntries, restoredPresets);
          setSaveSuccessMsg(
            `이전에 저장된 자료 ${restoredEntries.length}건이 자동으로 복원·유지되었습니다.`
          );
          return;
        } finally {
          autoRestoringRef.current = false;
        }
      }

      const nextEntries = Array.isArray(dispatchData.entries)
        ? renumberDispatchesByMonth(dispatchData.entries)
        : [];
      setEntries(nextEntries);
      applyPresetsData(presetsData as Record<string, unknown>);
      if (dispatchData.hasUserChanges) {
        writePersistedBackup(nextEntries, presetsData as Record<string, unknown>);
      }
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
        setEntries((curr) => {
          writePersistedBackup(curr, result as Record<string, unknown>);
          return curr;
        });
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
          const persisted = readPersistedBackup();
          if (msg.hasUserChanges === false && persisted) {
            return;
          }
          const synced = renumberDispatchesByMonth(msg.entries as DispatchEntry[]);
          setEntries(synced);
          if (msg.hasUserChanges) {
            writePersistedBackup(synced, presetsSnapshotRef.current);
          }
        } else if (msg.type === 'presets:sync' && msg.presets && typeof msg.presets === 'object') {
          const nextPresets = msg.presets as Record<string, unknown>;
          applyPresetsData(nextPresets);
          const existingPersisted = readPersistedBackup();
          if (existingPersisted) {
            writePersistedBackup(existingPersisted.dispatches, nextPresets);
          }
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

  const periodEntries = useMemo(() => {
    if (selectedYear === '전체' && selectedMonth === '전체') return entries;
    return entries.filter((entry) => {
      const monthKey = getDispatchMonthKey(entry);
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
  }, [entries, selectedYear, selectedMonth]);

  const activePeriodLabel =
    selectedYear === '전체' && selectedMonth === '전체'
      ? '전체 누적'
      : selectedYear === '미지정'
        ? '날짜 미지정'
        : `${selectedYear === '전체' ? '전체 년도' : `${selectedYear}년`} ${
            selectedMonth === '전체' ? '전체 월' : `${Number(selectedMonth)}월`
          }`;

  const summary = useMemo(() => {
    let downsizedCount = 0;
    let consolidatedCount = 0;
    let overlapWarningCount = 0;
    let pendingCount = 0;

    for (const entry of periodEntries) {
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
      total: periodEntries.length,
      downsizedCount,
      consolidatedCount,
      overlapWarningCount,
      pendingCount,
    };
  }, [periodEntries, overlapMap]);

  const handleSaveEntry = async (
    data: Omit<DispatchEntry, 'id' | 'no'>,
    existingId?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    setApiError('');
    setSaveSuccessMsg('');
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
      const nextEntries = Array.isArray(result.entries)
        ? renumberDispatchesByMonth(result.entries)
        : entries;
      setEntries(nextEntries);
      writePersistedBackup(nextEntries, buildPresetsSnapshot());
      setEditingEntry(null);
      const timeLabel = new Date().toLocaleTimeString('ko-KR', { hour12: false });
      setSaveSuccessMsg(
        existingId
          ? `배차 내역 수정사항이 정상적으로 저장되었습니다. (${timeLabel} · 총 ${nextEntries.length}건)`
          : `신규 배차 요청이 정상적으로 저장되었습니다. (${timeLabel} · 총 ${nextEntries.length}건)`
      );
      return { ok: true };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '배차 내역 저장 중 오류가 발생했습니다.';
      setApiError(message);
      return { ok: false, error: message };
    }
  };

  const handleDeleteEntry = async (id: string) => {
    setApiError('');
    try {
      const result = await authorizedFetch(`/api/dispatches/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (Array.isArray(result.entries)) {
        const nextEntries = renumberDispatchesByMonth(result.entries);
        setEntries(nextEntries);
        writePersistedBackup(nextEntries, buildPresetsSnapshot());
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
        const nextEntries = renumberDispatchesByMonth(result.entries);
        setEntries(nextEntries);
        writePersistedBackup(nextEntries, buildPresetsSnapshot());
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
        const nextEntries = renumberDispatchesByMonth(result.entries);
        setEntries(nextEntries);
        writePersistedBackup(nextEntries, buildPresetsSnapshot());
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
        const nextEntries = renumberDispatchesByMonth(result.entries);
        setEntries(nextEntries);
        writePersistedBackup(nextEntries, buildPresetsSnapshot());
      }
    } catch (err) {
      if (err instanceof Error) setApiError(err.message);
    }
  };

  const handleResetSamples = async () => {
    setApiError('');
    setSaveSuccessMsg('');
    try {
      const result = await authorizedFetch('/api/dispatches/reset', {
        method: 'POST',
      });
      if (Array.isArray(result.entries)) {
        const nextEntries = renumberDispatchesByMonth(result.entries);
        setEntries(nextEntries);
        writePersistedBackup(nextEntries, buildPresetsSnapshot());
      }
      setConfirmReset(false);
    } catch (err) {
      if (err instanceof Error) setApiError(err.message);
    }
  };

  const handleExportJsonBackup = async () => {
    const backup = await authorizedFetch('/api/backup');
    const mergedPresets = {
      ...buildPresetsSnapshot(),
      ...(backup.presets && typeof backup.presets === 'object' ? backup.presets : {}),
    };
    const normalizedBackup = {
      ...backup,
      presets: mergedPresets,
    };
    if (Array.isArray(backup.dispatches)) {
      writePersistedBackup(backup.dispatches as DispatchEntry[], mergedPresets);
    }
    const jsonText = JSON.stringify(normalizedBackup, null, 2);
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
    setApiError('');
    setSaveSuccessMsg('');
    const result = await authorizedFetch('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const nextEntries = Array.isArray(result.entries)
      ? renumberDispatchesByMonth(result.entries)
      : entries;
    setEntries(nextEntries);
    const nextPresets =
      result.presets && typeof result.presets === 'object'
        ? (result.presets as Record<string, unknown>)
        : buildPresetsSnapshot();
    if (result.presets && typeof result.presets === 'object') {
      applyPresetsData(nextPresets);
    }
    writePersistedBackup(nextEntries, nextPresets);
    const count = typeof result.count === 'number' ? result.count : payload.dispatches.length;
    const timeLabel = new Date().toLocaleTimeString('ko-KR', { hour12: false });
    setSaveSuccessMsg(
      `업로드된 백업 자료 ${count}건이 저장 및 반영되었습니다. (${timeLabel})`
    );
    return { count };
  };

  const handleSaveAllData = async (): Promise<{ count: number; savedAt: string }> => {
    setApiError('');
    setSaveSuccessMsg('');
    setSavingAll(true);
    try {
      const presetsSnapshot = buildPresetsSnapshot();
      const result = await authorizedFetch('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify({
          dispatches: entries,
          presets: presetsSnapshot,
          mode: 'replace',
        }),
      });
      const nextEntries = Array.isArray(result.entries)
        ? renumberDispatchesByMonth(result.entries)
        : entries;
      const nextPresets =
        result.presets && typeof result.presets === 'object'
          ? (result.presets as Record<string, unknown>)
          : presetsSnapshot;
      setEntries(nextEntries);
      applyPresetsData(nextPresets);
      writePersistedBackup(nextEntries, nextPresets);
      const savedAt = new Date().toISOString();
      const timeLabel = new Date(savedAt).toLocaleTimeString('ko-KR', { hour12: false });
      setSaveSuccessMsg(
        `현재 배차 자료 ${nextEntries.length}건 및 설정이 저장되었습니다. (${timeLabel})`
      );
      return { count: nextEntries.length, savedAt };
    } catch (err) {
      const message = err instanceof Error ? err.message : '자료 저장 중 오류가 발생했습니다.';
      setApiError(message);
      throw err;
    } finally {
      setSavingAll(false);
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
      <div className="min-h-screen bg-[#111113] flex items-center justify-center text-xs font-mono-tabular text-[#f2efeb]/60">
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

  const renderUtilityActions = (compact = false) => (
    <div className={compact ? 'flex flex-wrap items-center gap-2' : 'grid grid-cols-2 gap-2'}>
      <button
        type="button"
        onClick={() => void handleSaveAllData()}
        disabled={savingAll}
        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-mono-tabular font-bold border border-[#f2efeb] bg-[#f2efeb] text-[#111113] hover:bg-[#fdba74] hover:border-[#fdba74] hover:text-[#111113] disabled:opacity-60 transition-colors whitespace-nowrap"
      >
        <Save className="w-3.5 h-3.5 shrink-0" />
        {savingAll ? '저장 중...' : '자료 저장'}
      </button>

      <button
        type="button"
        onClick={() => setIsBackupModalOpen(true)}
        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-mono-tabular font-bold border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] hover:border-[#fdba74] hover:text-[#fdba74] transition-colors whitespace-nowrap"
      >
        <DatabaseBackup className="w-3.5 h-3.5 shrink-0" />
        백업·복원
      </button>

      <button
        type="button"
        onClick={() => exportDispatchesToCsv(periodEntries, overlapMap)}
        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-mono-tabular font-bold border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] hover:border-[#fdba74] hover:text-[#fdba74] transition-colors whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        {selectedYear !== '전체' || selectedMonth !== '전체' ? '조회기간 CSV' : '엑셀(CSV)'}
      </button>

      <button
        type="button"
        onClick={() => setIsPasswordModalOpen(true)}
        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-mono-tabular font-bold border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] hover:border-[#fdba74] hover:text-[#fdba74] transition-colors whitespace-nowrap"
      >
        <KeyRound className="w-3.5 h-3.5 shrink-0" />
        비밀번호 설정
      </button>

      <button
        type="button"
        onClick={handleLogout}
        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-mono-tabular font-bold border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] hover:border-[#fdba74] hover:text-[#fdba74] transition-colors whitespace-nowrap"
      >
        <Lock className="w-3.5 h-3.5 shrink-0" />
        잠금
      </button>

      {confirmReset ? (
        <div className="inline-flex items-center justify-between gap-1 border border-[#fdba74] bg-[#fdba74]/15 px-2 py-1 text-[11px] font-mono-tabular">
          <span className="text-[#fdba74] font-bold truncate">초기화?</span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleResetSamples}
              className="px-1.5 py-0.5 bg-[#fdba74] text-[#111113] font-bold hover:bg-[#fed7aa]"
            >
              확인
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="px-1.5 py-0.5 bg-[#111113] border border-[#f2efeb]/25 text-[#f2efeb] hover:bg-[#1c1c1f]"
            >
              취소
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmReset(true)}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-mono-tabular font-bold border border-[#f2efeb]/15 bg-[#111113] text-[#f2efeb]/65 hover:border-[#f2efeb]/50 hover:text-[#f2efeb] transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          예시 복원
        </button>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#111113] text-[#f2efeb]">
      {/* Variation 2: High-Contrast Dark Header */}
      <header className="bg-gradient-to-r from-[#111113] to-[#1a1512] border-b border-[#f2efeb]/80">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-8 py-5 sm:py-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveView('ledger');
            }}
            className="group block min-w-0"
          >
            <span className="block font-mono-tabular text-[11px] font-bold tracking-[0.14em] text-[#fdba74] leading-none">
              선행기술팀 · Logistics &amp; Dispatch
            </span>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-[-0.04em] text-[#f2efeb] leading-none">
              선행기술팀 용차 배차 관리대장
            </h1>
          </a>

          <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0">
            <div className="text-left sm:text-right">
              <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#f2efeb]/55">
                전체 등록 / 조회 건수
              </div>
              <div className="text-xl sm:text-2xl font-display font-extrabold text-[#f2efeb] tabular-nums leading-tight">
                {String(entries.length).padStart(2, '0')}건
                {(selectedYear !== '전체' || selectedMonth !== '전체') && (
                  <span className="ml-2 text-sm font-mono-tabular font-bold text-[#fdba74]">
                    ({activePeriodLabel}: {summary.total}건)
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenNewModal}
              className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 text-xs font-mono-tabular font-bold tracking-[0.06em] bg-[#fdba74] text-[#111113] hover:bg-[#f2efeb] hover:text-[#111113] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              신규 배차 요청
            </button>
          </div>
        </div>
      </header>

      {/* 4-Column Structural Navigation Grid */}
      <nav className="bg-[#111113] border-b border-[#f2efeb]/15">
        <div className="max-w-[1600px] mx-auto grid grid-cols-2 md:grid-cols-4 divide-x divide-[#f2efeb]/15">
          <button
            type="button"
            onClick={() => setActiveView('ledger')}
            className={`px-3 sm:px-6 py-3.5 text-left font-mono-tabular text-[11px] sm:text-xs tracking-[0.04em] transition-colors whitespace-nowrap truncate border-b-2 ${
              activeView === 'ledger'
                ? 'bg-[#1c1c1f] text-[#f2efeb] border-[#fdba74] font-bold'
                : 'bg-[#111113] text-[#f2efeb]/60 border-transparent hover:text-[#f2efeb] hover:bg-[#1c1c1f]/50 font-medium'
            }`}
          >
            <span className="text-[#fdba74] mr-1.5 hidden sm:inline">01.</span>
            배차 관리대장
          </button>
          <button
            type="button"
            onClick={() => setActiveView('dashboard')}
            className={`px-3 sm:px-6 py-3.5 text-left font-mono-tabular text-[11px] sm:text-xs tracking-[0.04em] transition-colors whitespace-nowrap truncate border-b-2 ${
              activeView === 'dashboard'
                ? 'bg-[#1c1c1f] text-[#f2efeb] border-[#fdba74] font-bold'
                : 'bg-[#111113] text-[#f2efeb]/60 border-transparent hover:text-[#f2efeb] hover:bg-[#1c1c1f]/50 font-medium'
            }`}
          >
            <span className="text-[#fdba74] mr-1.5 hidden sm:inline">02.</span>
            년·월별 통계 대시보드
          </button>
          <button
            type="button"
            onClick={() => setActiveView('standards')}
            className={`px-3 sm:px-6 py-3.5 text-left font-mono-tabular text-[11px] sm:text-xs tracking-[0.04em] transition-colors whitespace-nowrap truncate border-b-2 ${
              activeView === 'standards'
                ? 'bg-[#1c1c1f] text-[#f2efeb] border-[#fdba74] font-bold'
                : 'bg-[#111113] text-[#f2efeb]/60 border-transparent hover:text-[#f2efeb] hover:bg-[#1c1c1f]/50 font-medium'
            }`}
          >
            <span className="text-[#fdba74] mr-1.5 hidden sm:inline">03.</span>
            표준 적재 기준·SOP
          </button>
          <button
            type="button"
            onClick={() => setActiveView('kakao_batch')}
            className={`px-3 sm:px-6 py-3.5 text-left font-mono-tabular text-[11px] sm:text-xs tracking-[0.04em] transition-colors whitespace-nowrap truncate border-b-2 ${
              activeView === 'kakao_batch'
                ? 'bg-[#1c1c1f] text-[#f2efeb] border-[#fdba74] font-bold'
                : 'bg-[#111113] text-[#f2efeb]/60 border-transparent hover:text-[#f2efeb] hover:bg-[#1c1c1f]/50 font-medium'
            }`}
          >
            <span className="text-[#fdba74] mr-1.5 hidden sm:inline">04.</span>
            단톡방 양식·일괄발주
          </button>
        </div>
      </nav>

      {/* Main Content Container */}
      <main id="top" className="flex-1 max-w-[1600px] w-full mx-auto flex flex-col">
        {/* Global Feedback Banners */}
        {(saveSuccessMsg || apiError) && (
          <div className="px-4 sm:px-8 pt-4 space-y-2">
            {saveSuccessMsg && (
              <div className="bg-[#1c1c1f] border border-[#f2efeb]/25 text-[#f2efeb] text-xs font-medium px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#27c96d] shrink-0" />
                  {saveSuccessMsg}
                </span>
                <button
                  type="button"
                  onClick={() => setSaveSuccessMsg('')}
                  className="font-mono-tabular text-[11px] font-bold text-[#fdba74] hover:underline shrink-0"
                >
                  닫기
                </button>
              </div>
            )}

            {apiError && (
              <div className="bg-[#fdba74]/10 border border-[#fdba74] text-[#fed7aa] text-xs font-semibold px-4 py-2.5 flex items-center justify-between gap-3">
                <span>{apiError}</span>
                <button
                  type="button"
                  onClick={() => setApiError('')}
                  className="font-mono-tabular text-[11px] font-bold underline shrink-0"
                >
                  닫기
                </button>
              </div>
            )}
          </div>
        )}

        {activeView === 'ledger' ? (
          <div className="flex-1 grid grid-cols-1 xl:grid-cols-[1fr_340px]">
            {/* Left Main Ledger Area */}
            <div className="min-w-0 xl:border-r xl:border-[#f2efeb]/15 px-4 sm:px-8 py-5 sm:py-6 space-y-5">
              {/* Operational Rules Strip */}
              <div className="border-b border-[#f2efeb]/15 pb-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#f2efeb]/65">
                <p className="leading-relaxed">
                  <span className="font-mono-tabular font-bold text-[#fdba74]">운영 기준</span>
                  <span className="mx-2 text-[#f2efeb]/20" aria-hidden="true">/</span>
                  익일 배차는 전일 <span className="font-bold text-[#f2efeb]">15:00</span>까지 취합 마감
                  <span className="mx-2 text-[#f2efeb]/20" aria-hidden="true">·</span>
                  1100×1100 PLT 및 지그 규격 필수 기재
                  <span className="mx-2 text-[#f2efeb]/20" aria-hidden="true">·</span>
                  ±1일 중복 자동 감지 (4 PLT 이하 5톤 요청 금지)
                </p>
              </div>

              <DispatchLedgerTable
                entries={entries}
                overlapMap={overlapMap}
                notesLabel={notesLabel}
                itemNameLabel={itemNameLabel}
                categoryOptions={categoryPresets}
                selectedYear={selectedYear}
                selectedMonth={selectedMonth}
                onChangeYear={setSelectedYear}
                onChangeMonth={setSelectedMonth}
                onEdit={handleOpenEditModal}
                onDelete={handleDeleteEntry}
                onUpdateConfirmedTonnage={handleUpdateConfirmedTonnage}
                onUpdateDispatchStatus={handleUpdateDispatchStatus}
                onConsolidate={handleConsolidate}
                onOpenKakaoCopy={handleOpenKakaoCopy}
              />
            </div>

            {/* Right Dark Surface Summary Panel */}
            <aside className="bg-[#1c1c1f] border-t xl:border-t-0 border-[#f2efeb]/15 p-5 sm:p-7 flex flex-col gap-6">
              <div className="border-b border-[#f2efeb]/15 pb-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#f2efeb]/60">
                    {activePeriodLabel} 배차 건수
                  </div>
                  {(selectedYear !== '전체' || selectedMonth !== '전체') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedYear('전체');
                        setSelectedMonth('전체');
                      }}
                      className="font-mono-tabular text-[10px] font-bold text-[#fdba74] hover:underline whitespace-nowrap"
                    >
                      전체 보기
                    </button>
                  )}
                </div>
                <div className="mt-1.5 text-5xl font-display font-extrabold tracking-[-0.04em] text-[#f2efeb] tabular-nums leading-none">
                  {String(summary.total).padStart(2, '0')}
                  <span className="text-lg font-sans font-bold ml-1.5 text-[#f2efeb]/55">건</span>
                </div>
                <div className="mt-2 font-mono-tabular text-[11px] text-[#f2efeb]/55 tabular-nums">
                  {loadingEntries
                    ? '데이터 불러오는 중...'
                    : summary.pendingCount > 0
                      ? `검증대기 ${summary.pendingCount}건`
                      : '전건 표준 검증 반영'}
                </div>
              </div>

              <div className="border-b border-[#f2efeb]/15 pb-5">
                <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#f2efeb]/60">
                  적정 톤수 절감
                </div>
                <div className="mt-1.5 text-5xl font-display font-extrabold tracking-[-0.04em] text-[#fdba74] tabular-nums leading-none">
                  {String(summary.downsizedCount).padStart(2, '0')}
                  <span className="text-lg font-sans font-bold ml-1.5 text-[#f2efeb]/55">건</span>
                </div>
                <div className="mt-2 font-mono-tabular text-[11px] text-[#f2efeb]/55">
                  표준 적재 검증 기반 하향 확정
                </div>
              </div>

              <div className="border-b border-[#f2efeb]/15 pb-5">
                <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#f2efeb]/60">
                  ±1일 동일 노선 합차
                </div>
                <div className="mt-1.5 text-4xl font-display font-extrabold tracking-[-0.04em] text-[#f2efeb] tabular-nums leading-none">
                  {String(summary.consolidatedCount).padStart(2, '0')}
                  <span className="text-base font-sans font-bold ml-1.5 text-[#f2efeb]/55">건 합차</span>
                </div>
                <div
                  className={`mt-2 font-mono-tabular text-[11px] font-bold tabular-nums ${
                    summary.overlapWarningCount > 0 ? 'text-[#fdba74]' : 'text-[#f2efeb]/55'
                  }`}
                >
                  {summary.overlapWarningCount > 0
                    ? `합차 검토 대상 ${summary.overlapWarningCount}건 감지`
                    : '중복·합차 경고 없음'}
                </div>
              </div>

              <div>
                <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#f2efeb]/60 mb-2.5">
                  관리 도구
                </div>
                {renderUtilityActions(false)}
              </div>

              <div className="bg-[#fdba74] text-[#111113] p-5 mt-auto">
                <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-[#111113]/75">
                  일일 배차 진행 구간
                </div>
                <div className="mt-1.5 text-base font-extrabold tracking-tight text-[#111113]">
                  {sopPhase.stage}
                </div>
                <p className="mt-1.5 text-xs text-[#111113]/85 leading-relaxed tabular-nums">
                  {sopPhase.timeInfo}. 4 PLT 이하 5톤 요청은 적재 검증에서 자동 차단됩니다.
                </p>
              </div>
            </aside>
          </div>
        ) : (
          <div className="px-4 sm:px-8 py-5 sm:py-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f2efeb]/15 pb-4">
              <div className="text-xs text-[#f2efeb]/70">
                <span className="font-mono-tabular font-bold text-[#fdba74]">{sopPhase.stage}</span>
                <span className="mx-2 text-[#f2efeb]/25" aria-hidden="true">·</span>
                <span className="tabular-nums">{sopPhase.timeInfo}</span>
              </div>
              {renderUtilityActions(true)}
            </div>

            {activeView === 'dashboard' && (
              <DispatchDashboardView
                entries={entries}
                overlapMap={overlapMap}
                selectedYear={selectedYear}
                selectedMonth={selectedMonth}
                onChangeYear={setSelectedYear}
                onChangeMonth={setSelectedMonth}
                onJumpToLedger={(year, month) => {
                  if (year !== undefined) setSelectedYear(year);
                  if (month !== undefined) setSelectedMonth(month);
                  setActiveView('ledger');
                }}
                onCreateNew={handleOpenNewModal}
              />
            )}

            {activeView === 'standards' && <StandardCriteriaView />}

            {activeView === 'kakao_batch' && (
              <KakaoAndBatchView
                entries={entries}
                selectedEntryForKakao={selectedEntryForKakao}
              />
            )}
          </div>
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
        currentPresetCounts={{
          requesters: requesterPresets.length,
          managers: originManagerPresets.length,
          locations: locationPresets.length,
          tonnages: tonnagePresets.length,
          bodyTypes: bodyTypePresets.length,
        }}
        onExportBackup={handleExportJsonBackup}
        onRestoreBackup={handleRestoreJsonBackup}
        onSaveCurrentData={handleSaveAllData}
        onClose={() => setIsBackupModalOpen(false)}
      />
    </div>
  );
}
