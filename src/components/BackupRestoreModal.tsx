import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileUp,
  Upload,
  X,
} from 'lucide-react';

export interface RestoreBackupPayload {
  dispatches: unknown[];
  presets?: Record<string, unknown>;
  mode: 'replace' | 'merge';
}

interface BackupRestoreModalProps {
  isOpen: boolean;
  currentEntryCount: number;
  onExportBackup: () => Promise<void>;
  onRestoreBackup: (payload: RestoreBackupPayload) => Promise<{ count: number }>;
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
  onExportBackup,
  onRestoreBackup,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreMode, setRestoreMode] = useState<'replace' | 'merge'>('replace');
  const [preview, setPreview] = useState<ParsedBackupPreview | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setExporting(false);
    setRestoring(false);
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
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.dispatches)) {
        setErrorMsg('올바른 배차 관리대장 백업 파일(.json)이 아닙니다.');
        return;
      }
      const presets =
        parsed.presets && typeof parsed.presets === 'object' && !Array.isArray(parsed.presets)
          ? (parsed.presets as Record<string, unknown>)
          : undefined;

      setPreview({
        fileName: file.name,
        exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
        dispatches: parsed.dispatches,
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
        `백업 데이터 ${result.count}건이 성공적으로 복원되어 접속 중인 모든 화면에 반영되었습니다.`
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

  const formatExportedAt = (iso: string | null) => {
    if (!iso) return '일시 정보 없음';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('ko-KR');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-restore-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#1e3a8a] text-white flex items-center justify-center shrink-0">
              <DatabaseBackup className="w-4 h-4" />
            </div>
            <div>
              <h2 id="backup-restore-title" className="text-sm sm:text-base font-bold text-slate-900">
                재배포용 데이터 백업 및 복원
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                기능 업데이트·재배포 전후 기존 배차 내역과 프리셋 유지
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Step 1: Backup Export */}
          <section className="rounded-lg border border-blue-200 bg-blue-50/50 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-blue-950">
                1. 재배포 전 백업 다운로드 (현재 {currentEntryCount}건)
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              앱 업데이트 및 재배포 직전에 현재 배차 내역 전체와 요청자·출도착지·차종 프리셋 설정을 백업 파일(.json)로 내려받으세요.
            </p>
            <button
              type="button"
              onClick={handleDownloadBackup}
              disabled={exporting || restoring}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#1e3a8a] text-white hover:bg-blue-900 disabled:opacity-60 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? '백업 생성 중...' : '전체 데이터 백업 다운로드 (.json)'}
            </button>
          </section>

          {/* Step 2: Backup Restore */}
          <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                2. 재배포 후 백업 파일 복원
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                재배포가 완료된 후 내려받았던 백업 파일(.json)을 선택하면 기존 데이터를 복원하고 접속 중인 모든 팀원 화면에 즉시 반영합니다.
              </p>
            </div>

            <div className="space-y-2">
              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="restore-mode"
                  checked={restoreMode === 'replace'}
                  onChange={() => setRestoreMode('replace')}
                  className="mt-0.5 text-blue-900"
                />
                <span>
                  <span className="font-semibold text-slate-900">백업 데이터로 전체 교체 (권장)</span>
                  <span className="block text-[11px] text-slate-500">
                    재배포 직후 생성된 기본 예시 항목을 지우고 백업 시점 데이터로 정확히 복원합니다.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="restore-mode"
                  checked={restoreMode === 'merge'}
                  onChange={() => setRestoreMode('merge')}
                  className="mt-0.5 text-blue-900"
                />
                <span>
                  <span className="font-semibold text-slate-900">현재 데이터와 병합 복원</span>
                  <span className="block text-[11px] text-slate-500">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 cursor-pointer transition-colors"
              >
                <FileUp className="w-3.5 h-3.5" />
                백업 파일(.json) 선택하기
              </label>
            </div>

            {preview && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
                <div className="font-semibold text-slate-900 truncate">
                  선택된 파일: {preview.fileName}
                </div>
                <div className="text-slate-600 space-y-0.5">
                  <div>· 백업 일시: {formatExportedAt(preview.exportedAt)}</div>
                  <div>· 포함 배차 건수: {preview.dispatches.length}건</div>
                  <div>· 프리셋 설정 포함: {preview.presets ? '예 (요청자·출도착지·차종 등)' : '아니오'}</div>
                </div>
                <button
                  type="button"
                  onClick={handleExecuteRestore}
                  disabled={restoring || exporting}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {restoring ? '복원 반영 중...' : '선택한 백업으로 복원 실행'}
                </button>
              </div>
            )}
          </section>

          {errorMsg && (
            <div className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 transition-colors"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};
