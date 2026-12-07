import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileUp,
  Save,
  Upload,
  X,
} from 'lucide-react';

export interface RestoreBackupPayload {
  dispatches: unknown[];
  presets?: Record<string, unknown>;
  mode: 'replace' | 'merge';
}

interface PresetCounts {
  requesters: number;
  managers: number;
  locations: number;
  tonnages: number;
  bodyTypes: number;
}

interface BackupRestoreModalProps {
  isOpen: boolean;
  currentEntryCount: number;
  currentPresetCounts: PresetCounts;
  onExportBackup: () => Promise<void>;
  onRestoreBackup: (payload: RestoreBackupPayload) => Promise<{ count: number }>;
  onSaveCurrentData: () => Promise<{ count: number; savedAt: string }>;
  onClose: () => void;
}

interface ParsedBackupPreview {
  fileName: string;
  exportedAt: string | null;
  dispatches: unknown[];
  presets?: Record<string, unknown>;
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  isOpen,
  currentEntryCount,
  currentPresetCounts,
  onExportBackup,
  onRestoreBackup,
  onSaveCurrentData,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [savingCurrent, setSavingCurrent] = useState(false);
  const [restoreMode, setRestoreMode] = useState<'replace' | 'merge'>('replace');
  const [preview, setPreview] = useState<ParsedBackupPreview | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setExporting(false);
    setRestoring(false);
    setSavingCurrent(false);
    setRestoreMode('replace');
    setPreview(null);
    setErrorMsg('');
    setSuccessMsg('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDownloadBackup = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setExporting(true);
    try {
      await onExportBackup();
      setSuccessMsg('현재 배차 내역과 프리셋 설정이 백업 파일(.json)로 저장되었습니다.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '백업 파일 생성에 실패했습니다.');
    } finally {
      setExporting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    setSuccessMsg('');
    setPreview(null);
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsedRaw = JSON.parse(text) as unknown;
      const isDirectArray = Array.isArray(parsedRaw);
      const parsedObj =
        !isDirectArray && parsedRaw && typeof parsedRaw === 'object'
          ? (parsedRaw as Record<string, unknown>)
          : null;
      const dispatches = isDirectArray
        ? parsedRaw
        : parsedObj && Array.isArray(parsedObj.dispatches)
          ? parsedObj.dispatches
          : null;

      if (!dispatches) {
        setErrorMsg('올바른 배차 관리대장 백업 파일(.json)이 아닙니다.');
        return;
      }
      const presets =
        parsedObj?.presets && typeof parsedObj.presets === 'object' && !Array.isArray(parsedObj.presets)
          ? (parsedObj.presets as Record<string, unknown>)
          : undefined;

      setPreview({
        fileName: file.name,
        exportedAt: typeof parsedObj?.exportedAt === 'string' ? parsedObj.exportedAt : null,
        dispatches,
        presets,
      });
    } catch {
      setErrorMsg('JSON 파일을 읽는 데 실패했습니다. 손상되지 않은 백업 파일인지 확인해 주세요.');
    }
  };

  const handleExecuteRestore = async () => {
    if (!preview || restoring) return;
    setErrorMsg('');
    setSuccessMsg('');
    setRestoring(true);
    try {
      const result = await onRestoreBackup({
        dispatches: preview.dispatches,
        presets: preview.presets,
        mode: restoreMode,
      });
      setSuccessMsg(
        `업로드된 자료 ${result.count}건이 저장 및 복원되어 모든 화면에 반영되었습니다.`
      );
      setPreview(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '백업 복원 중 오류가 발생했습니다.');
    } finally {
      setRestoring(false);
    }
  };

  const handleSaveDataClick = async () => {
    if (preview) {
      await handleExecuteRestore();
      return;
    }
    if (savingCurrent || restoring || exporting) return;
    setErrorMsg('');
    setSuccessMsg('');
    setSavingCurrent(true);
    try {
      const result = await onSaveCurrentData();
      setSuccessMsg(
        `현재 배차 자료 ${result.count}건과 프리셋 설정이 안전하게 저장되었습니다.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '자료 저장 중 오류가 발생했습니다.');
    } finally {
      setSavingCurrent(false);
    }
  };

  const formatPresetSummary = (presetsObj?: Record<string, unknown>) => {
    if (!presetsObj) return '아니오';
    const countOf = (val: unknown) => (Array.isArray(val) ? val.length : 0);
    const reqCount = countOf(presetsObj.requesters);
    const mgrCount = countOf(
      presetsObj.originManagers ?? presetsObj.waypointManagers ?? presetsObj.destinationManagers
    );
    const locCount = countOf(presetsObj.locations);
    const tonCount = countOf(presetsObj.tonnages);
    const bodyCount = countOf(presetsObj.bodyTypes);
    return `예 (요청자 ${reqCount} · 담당자 ${mgrCount} · 업체/주소 ${locCount} · 톤수 ${tonCount} · 차종 ${bodyCount})`;
  };

  const formatExportedAt = (iso: string | null) => {
    if (!iso) return '일시 정보 없음';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('ko-KR');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090b]/80 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-restore-title"
    >
      <div className="w-full max-w-lg bg-[#1c1c1f] border border-[#f2efeb]/25 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#f2efeb]/15 bg-[#111113]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-[#fdba74] text-[#111113] flex items-center justify-center shrink-0">
              <DatabaseBackup className="w-4 h-4" />
            </div>
            <div>
              <h2 id="backup-restore-title" className="text-sm sm:text-base font-extrabold text-[#f2efeb] tracking-tight">
                재배포용 데이터 백업 및 복원
              </h2>
              <p className="text-xs text-[#f2efeb]/60 mt-0.5">
                기능 업데이트·재배포 전후 기존 배차 내역과 프리셋 유지
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-1.5 text-[#f2efeb]/60 hover:text-[#f2efeb] hover:bg-[#f2efeb]/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Step 1: Backup Export */}
          <section className="border border-[#f2efeb]/20 bg-[#111113] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-[#f2efeb]">
                1. 재배포 전 백업 다운로드 (현재 {currentEntryCount}건)
              </h3>
            </div>
            <p className="text-xs text-[#f2efeb]/65 leading-relaxed">
              앱 업데이트 및 재배포 직전에 현재 배차 내역 전체와 5가지 등록관리 항목(요청자 {currentPresetCounts.requesters} · 담당자 {currentPresetCounts.managers} · 업체명/주소 {currentPresetCounts.locations} · 요청 톤수 {currentPresetCounts.tonnages} · 요청 차종 {currentPresetCounts.bodyTypes})을 백업 파일(.json)로 내려받으세요.
            </p>
            <button
              type="button"
              onClick={handleDownloadBackup}
              disabled={exporting || restoring}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-mono-tabular font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] disabled:opacity-60 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? '백업 생성 중...' : '전체 데이터 백업 다운로드 (.json)'}
            </button>
          </section>

          {/* Step 2: Backup Restore */}
          <section className="border border-[#f2efeb]/15 bg-[#161618] p-4 space-y-3">
            <div>
              <h3 className="text-xs font-extrabold text-[#f2efeb]">
                2. 재배포 후 백업 파일 복원
              </h3>
              <p className="text-xs text-[#f2efeb]/65 mt-1 leading-relaxed">
                재배포가 완료된 후 내려받았던 백업 파일(.json)을 선택하면 기존 데이터를 복원하고 접속 중인 모든 팀원 화면에 즉시 반영합니다.
              </p>
            </div>

            <div className="space-y-2">
              <label className="flex items-start gap-2 text-xs text-[#f2efeb] cursor-pointer">
                <input
                  type="radio"
                  name="restore-mode"
                  checked={restoreMode === 'replace'}
                  onChange={() => setRestoreMode('replace')}
                  className="mt-0.5 accent-[#fdba74]"
                />
                <span>
                  <span className="font-bold text-[#f2efeb]">백업 데이터로 전체 교체 (권장)</span>
                  <span className="block text-[11px] text-[#f2efeb]/55">
                    재배포 직후 생성된 기본 예시 항목을 지우고 백업 시점 데이터로 정확히 복원합니다.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 text-xs text-[#f2efeb] cursor-pointer">
                <input
                  type="radio"
                  name="restore-mode"
                  checked={restoreMode === 'merge'}
                  onChange={() => setRestoreMode('merge')}
                  className="mt-0.5 accent-[#fdba74]"
                />
                <span>
                  <span className="font-bold text-[#f2efeb]">현재 데이터와 병합 복원</span>
                  <span className="block text-[11px] text-[#f2efeb]/55">
                    현재 등록된 내역을 유지한 채 백업 파일의 배차 내역을 추가·업데이트합니다.
                  </span>
                </span>
              </label>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
                id="backup-json-file-input"
              />
              <label
                htmlFor="backup-json-file-input"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono-tabular font-bold border border-[#f2efeb]/30 bg-[#111113] text-[#f2efeb] hover:bg-[#f2efeb] hover:text-[#111113] cursor-pointer transition-colors"
              >
                <FileUp className="w-3.5 h-3.5" />
                백업 파일(.json) 선택하기
              </label>
            </div>

            {preview && (
              <div className="border border-[#f2efeb]/25 bg-[#111113] p-3 space-y-2 text-xs">
                <div className="font-bold text-[#f2efeb] truncate">
                  선택된 파일: {preview.fileName}
                </div>
                <div className="text-[#f2efeb]/65 space-y-0.5">
                  <div>· 백업 일시: {formatExportedAt(preview.exportedAt)}</div>
                  <div>· 포함 배차 건수: {preview.dispatches.length}건</div>
                  <div>· 등록관리 항목 포함: {formatPresetSummary(preview.presets)}</div>
                </div>
                <button
                  type="button"
                  onClick={handleExecuteRestore}
                  disabled={restoring || exporting || savingCurrent}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-mono-tabular font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] disabled:opacity-60 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {restoring ? '업로드 자료 저장 중...' : '업로드 자료 저장 및 복원 실행'}
                </button>
              </div>
            )}
          </section>

          {errorMsg && (
            <div className="text-xs font-semibold text-[#fed7aa] bg-[#fdba74]/15 border border-[#fdba74] px-3.5 py-2.5">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2 text-xs font-medium text-[#f2efeb] bg-[#111113] border border-[#27c96d]/50 px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#27c96d] shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#f2efeb]/15 bg-[#111113] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleSaveDataClick}
            disabled={restoring || exporting || savingCurrent}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-mono-tabular font-bold bg-[#f2efeb] text-[#111113] hover:bg-[#fdba74] disabled:opacity-60 transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            {restoring || savingCurrent
              ? '자료 저장 중...'
              : preview
                ? '업로드 자료 저장'
                : '자료 저장'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-mono-tabular font-bold border border-[#f2efeb]/25 bg-[#1c1c1f] text-[#f2efeb] hover:bg-[#f2efeb] hover:text-[#111113] transition-colors"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};
