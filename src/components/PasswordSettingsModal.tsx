import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, X } from 'lucide-react';

interface PasswordSettingsModalProps {
  isOpen: boolean;
  authToken: string;
  envManaged: boolean;
  onClose: () => void;
  onLogout: () => void;
}

export const PasswordSettingsModal: React.FC<PasswordSettingsModalProps> = ({
  isOpen,
  authToken,
  envManaged,
  onClose,
  onLogout,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen) return null;

  const resetForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cur = currentPassword.trim();
    const next = newPassword.trim();
    const conf = confirmPassword.trim();

    if (!cur) {
      setErrorMsg('현재 비밀번호를 입력해 주세요.');
      return;
    }
    if (next.length < 4 || next.length > 128) {
      setErrorMsg('새 비밀번호는 4자 이상 128자 이하로 입력해 주세요.');
      return;
    }
    if (next !== conf) {
      setErrorMsg('새 비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/password', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          currentPassword: cur,
          newPassword: next,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || '비밀번호 변경에 실패했습니다.');
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg(
        '접속 비밀번호가 변경되어 SQLite DB에 저장되었습니다. 다른 접속 세션은 새 비밀번호로 다시 로그인해야 합니다.'
      );
    } catch {
      setErrorMsg('서버 통신 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#09090b]/80 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#1c1c1f] border border-[#f2efeb]/25 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-[#111113] border-b border-[#f2efeb]/15 text-[#f2efeb] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#fdba74]" />
            <h2 className="text-sm font-extrabold tracking-tight">사용자 접속 비밀번호 설정</h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="닫기"
            className="p-1 text-[#f2efeb]/60 hover:text-[#f2efeb]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {envManaged ? (
            <div className="bg-[#111113] border border-[#f2efeb]/15 p-3.5 text-xs text-[#f2efeb] leading-relaxed">
              현재 서버 환경변수(<span className="font-mono-tabular font-bold">APP_ACCESS_PASSWORD</span>)가
              설정되어 있어 앱 내부에서 비밀번호를 변경할 수 없습니다. 변경이 필요하면 AI Studio Secrets에서
              값을 수정하거나 제거해 주세요.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#f2efeb]/65">
                  링크 접속 시 사용하는 공통 비밀번호를 변경합니다.
                </span>
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-mono-tabular font-bold text-[#f2efeb]/65 hover:text-[#f2efeb]"
                >
                  {showPasswords ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      숨기기
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      표시
                    </>
                  )}
                </button>
              </div>

              <div>
                <label
                  htmlFor="cur-pwd"
                  className="block text-xs font-bold text-[#f2efeb] mb-1"
                >
                  현재 비밀번호
                </label>
                <input
                  id="cur-pwd"
                  type={showPasswords ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="현재 사용 중인 비밀번호"
                  className="w-full h-9 px-3 text-xs border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                />
              </div>

              <div>
                <label
                  htmlFor="new-pwd"
                  className="block text-xs font-bold text-[#f2efeb] mb-1"
                >
                  새 비밀번호 (4자 이상)
                </label>
                <input
                  id="new-pwd"
                  type={showPasswords ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="새로 설정할 비밀번호"
                  className="w-full h-9 px-3 text-xs border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                />
              </div>

              <div>
                <label
                  htmlFor="conf-pwd"
                  className="block text-xs font-bold text-[#f2efeb] mb-1"
                >
                  새 비밀번호 확인
                </label>
                <input
                  id="conf-pwd"
                  type={showPasswords ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="새 비밀번호 다시 입력"
                  className="w-full h-9 px-3 text-xs border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                />
              </div>

              {errorMsg && (
                <div className="text-xs font-semibold text-[#fed7aa] bg-[#fdba74]/15 border border-[#fdba74] px-3 py-2">
                  {errorMsg}
                </div>
              )}

              {successMsg && (
                <div className="flex items-start gap-2 text-xs font-medium text-[#f2efeb] bg-[#111113] border border-[#27c96d]/50 px-3 py-2">
                  <CheckCircle2 className="w-4 h-4 text-[#27c96d] shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3.5 py-2 text-xs font-mono-tabular font-bold text-[#f2efeb] bg-[#111113] border border-[#f2efeb]/25 hover:bg-[#f2efeb] hover:text-[#111113] transition-colors"
                >
                  닫기
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-mono-tabular font-bold text-[#111113] bg-[#fdba74] hover:bg-[#fed7aa] disabled:opacity-60 transition-colors"
                >
                  {submitting ? '저장 중...' : '비밀번호 변경 저장'}
                </button>
              </div>
            </form>
          )}

          <div className="pt-3 border-t border-[#f2efeb]/15 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#f2efeb]/60">
              자리를 비울 때 화면을 잠글 수 있습니다.
            </span>
            <button
              type="button"
              onClick={() => {
                handleClose();
                onLogout();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono-tabular font-bold text-[#f2efeb] bg-[#111113] border border-[#f2efeb]/25 hover:bg-[#f2efeb] hover:text-[#111113] transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              지금 화면 잠금
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
