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
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#09090b]/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-confirm-title"
    >
      <div className="w-full max-w-md bg-[#1c1c1f] border border-[#f2efeb]/25 shadow-2xl overflow-hidden">
        <div className="bg-[#111113] border-b border-[#f2efeb]/15 text-[#f2efeb] px-5 py-4 flex items-center gap-3">
          <div className="w-9 h-9 bg-[#fdba74] flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5 text-[#111113]" />
          </div>
          <div>
            <h2 id="session-confirm-title" className="text-sm sm:text-base font-extrabold tracking-tight">
              접속 시간 15분 경과 안내
            </h2>
            <p className="text-xs text-[#f2efeb]/60 mt-0.5">
              공용 비밀번호 접속 보안 확인
            </p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-[#f2efeb] leading-relaxed font-medium">
            비밀번호 입력 후 <span className="font-extrabold text-[#fdba74]">15분</span>이 지났습니다.
            <br />
            현재 접속 상태를 계속 유지하시겠습니까?
          </p>

          <div className="bg-[#111113] border border-[#f2efeb]/15 px-3.5 py-2.5 text-xs text-[#f2efeb] flex items-center justify-between gap-2">
            <span>응답이 없으면 보안상 자동 잠금됩니다.</span>
            <span className="font-mono-tabular font-bold text-sm text-[#fdba74] shrink-0">
              {formatRemaining(remainingSeconds)}
            </span>
          </div>

          {errorMessage && (
            <div className="text-xs font-semibold text-[#fed7aa] bg-[#fdba74]/15 border border-[#fdba74] px-3 py-2">
              {errorMessage}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onDisconnect}
              disabled={extending}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono-tabular font-bold border border-[#f2efeb]/25 bg-[#111113] text-[#f2efeb] hover:bg-[#f2efeb] hover:text-[#111113] disabled:opacity-60 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              접속 종료 (잠금)
            </button>
            <button
              type="button"
              onClick={onExtend}
              disabled={extending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-mono-tabular font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] disabled:opacity-60 transition-colors"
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
