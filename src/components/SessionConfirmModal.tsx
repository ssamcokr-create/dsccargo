import React from 'react';
import { Clock, LogOut, ShieldCheck } from 'lucide-react';

interface SessionConfirmModalProps {
  isOpen: boolean;
  remainingSeconds: number;
  extending: boolean;
  errorMessage: string;
  onExtend: () => void;
  onDisconnect: () => void;
}

function formatRemaining(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const SessionConfirmModal: React.FC<SessionConfirmModalProps> = ({
  isOpen,
  remainingSeconds,
  extending,
  errorMessage,
  onExtend,
  onDisconnect,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-confirm-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="bg-[#1e3a8a] text-white px-5 py-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 id="session-confirm-title" className="text-sm sm:text-base font-bold">
              접속 시간 15분 경과 안내
            </h2>
            <p className="text-xs text-blue-100 mt-0.5">
              공용 비밀번호 접속 보안 확인
            </p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-800 leading-relaxed font-medium">
            비밀번호 입력 후 <span className="font-bold text-blue-950">15분</span>이 지났습니다.
            <br />
            현재 접속 상태를 계속 유지하시겠습니까?
          </p>

          <div className="bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 text-xs text-amber-900 flex items-center justify-between gap-2">
            <span>응답이 없으면 보안상 자동 잠금됩니다.</span>
            <span className="font-mono-tabular font-bold text-sm text-amber-950 shrink-0">
              {formatRemaining(remainingSeconds)}
            </span>
          </div>

          {errorMessage && (
            <div className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {errorMessage}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onDisconnect}
              disabled={extending}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              접속 종료 (잠금)
            </button>
            <button
              type="button"
              onClick={onExtend}
              disabled={extending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#1e3a8a] text-white hover:bg-blue-900 disabled:opacity-60 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {extending ? '연장 처리 중...' : '접속 유지하기'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
