import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';

export interface SessionAuthMeta {
  promptAfterMs: number;
  graceMs: number;
  expiresAt: number;
}

interface AccessGateProps {
  initialized: boolean;
  noticeMessage?: string;
  onAuthenticated: (token: string, envManaged: boolean, meta?: SessionAuthMeta) => void;
}

export const AccessGate: React.FC<AccessGateProps> = ({
  initialized,
  noticeMessage,
  onAuthenticated,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const trimmed = password.trim();
    if (!trimmed) {
      setErrorMsg('비밀번호를 입력해 주세요.');
      return;
    }

    if (!initialized) {
      if (trimmed.length < 4) {
        setErrorMsg('초기 비밀번호는 4자 이상으로 설정해 주세요.');
        return;
      }
      if (trimmed !== confirmPassword.trim()) {
        setErrorMsg('비밀번호 확인이 일치하지 않습니다.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = initialized ? '/api/auth/login' : '/api/auth/setup';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || '인증에 실패했습니다. 다시 시도해 주세요.');
        return;
      }
      if (data.token) {
        const meta: SessionAuthMeta | undefined =
          typeof data.promptAfterMs === 'number' &&
          typeof data.graceMs === 'number' &&
          typeof data.expiresAt === 'number'
            ? {
                promptAfterMs: data.promptAfterMs,
                graceMs: data.graceMs,
                expiresAt: data.expiresAt,
              }
            : undefined;
        onAuthenticated(data.token, Boolean(data.envManaged), meta);
      } else {
        setErrorMsg('인증 토큰을 발급받지 못했습니다.');
      }
    } catch {
      setErrorMsg('서버 연결에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#111113] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md bg-[#1c1c1f] border border-[#f2efeb]/20 overflow-hidden shadow-2xl">
        <div className="bg-[#111113] text-[#f2efeb] px-6 py-5 border-b border-[#f2efeb]/20">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-[#fdba74] flex items-center justify-center shrink-0">
              {initialized ? (
                <Lock className="w-4 h-4 text-[#111113]" />
              ) : (
                <KeyRound className="w-4 h-4 text-[#111113]" />
              )}
            </div>
            <div>
              <span className="block font-mono-tabular uppercase tracking-[0.14em] text-[10px] font-bold text-[#fdba74] leading-none">
                Advanced Technology Team
              </span>
              <h1 className="font-display text-base font-extrabold tracking-tight mt-1.5 text-[#f2efeb]">
                선행기술팀 용차 배차 관리대장
              </h1>
              <p className="text-xs text-[#f2efeb]/65 mt-0.5">
                {initialized
                  ? '링크 접속 시 비밀번호 인증이 필요합니다'
                  : '최초 실행 · 접속 비밀번호를 먼저 설정해 주세요'}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {noticeMessage && (
            <div className="text-xs font-medium text-amber-300 bg-amber-500/10 border border-amber-400/40 px-3.5 py-2.5 leading-relaxed">
              {noticeMessage}
            </div>
          )}

          {!initialized && (
            <div className="flex items-start gap-2.5 bg-[#111113] border border-[#f2efeb]/15 px-3.5 py-2.5 text-xs text-[#f2efeb] leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-[#fdba74] shrink-0 mt-0.5" />
              <span>
                설정한 비밀번호는 서버 SQLite 데이터베이스에 암호화 저장되며, 이후 링크로
                접속하는 사용자에게 동일하게 적용됩니다.
              </span>
            </div>
          )}

          <div>
            <label
              htmlFor="access-password-input"
              className="block text-xs font-bold text-[#f2efeb] mb-1.5"
            >
              {initialized ? '접속 비밀번호' : '새 접속 비밀번호 (4자 이상)'}
            </label>
            <div className="relative">
              <input
                id="access-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                autoComplete={initialized ? 'current-password' : 'new-password'}
                placeholder={
                  initialized ? '비밀번호를 입력하세요' : '사용할 비밀번호를 입력하세요'
                }
                className="w-full h-10 pl-3 pr-10 text-sm border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#f2efeb]/60 hover:text-[#f2efeb]"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {!initialized && (
            <div>
              <label
                htmlFor="access-password-confirm"
                className="block text-xs font-bold text-[#f2efeb] mb-1.5"
              >
                비밀번호 확인
              </label>
              <input
                id="access-password-confirm"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="비밀번호를 한 번 더 입력하세요"
                className="w-full h-10 px-3 text-sm border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
              />
            </div>
          )}

          {errorMsg && (
            <div className="text-xs font-semibold text-[#fed7aa] bg-[#fdba74]/15 border border-[#fdba74] px-3 py-2">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-10 text-xs font-mono-tabular font-bold tracking-[0.06em] text-[#111113] bg-[#fdba74] hover:bg-[#fed7aa] disabled:opacity-60 transition-colors"
          >
            {submitting
              ? '확인 중...'
              : initialized
                ? '관리대장 접속하기'
                : '비밀번호 설정 후 접속'}
          </button>
        </form>
      </div>
    </div>
  );
};
