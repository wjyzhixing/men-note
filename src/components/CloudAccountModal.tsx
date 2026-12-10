import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { CloudSession, SyncStatus } from '../types/noodle';
import { apiLogin, apiLogout, apiRegister } from '../services/api';
import { BrandBowlLogo } from './icons/NoodleIcons';

interface CloudAccountModalProps {
  open: boolean;
  session: CloudSession | null;
  syncStatus: SyncStatus;
  pendingCount: number;
  lastError: string | null;
  onClose: () => void;
  onAuthSuccess: (session: CloudSession, isNewUser: boolean) => Promise<void>;
  onManualSync: () => Promise<void>;
  onLogout: (clearLocalData: boolean) => Promise<void>;
}

export const CloudAccountModal: React.FC<CloudAccountModalProps> = ({
  open,
  session,
  syncStatus,
  pendingCount,
  lastError,
  onClose,
  onAuthSuccess,
  onManualSync,
  onLogout,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmClearLogout, setConfirmClearLogout] = useState(false);

  useEffect(() => {
    if (open) {
      setMode('login');
      setFormError(null);
      setConfirmClearLogout(false);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!username.trim() || !password) {
      setFormError('请填写用户名和密码哦');
      return;
    }

    setSubmitting(true);
    try {
      const res =
        mode === 'register'
          ? await apiRegister({
              username: username.trim(),
              password,
              nickname: nickname.trim() || undefined,
            })
          : await apiLogin({
              username: username.trim(),
              password,
            });

      const nextSession: CloudSession = {
        token: res.token,
        user: res.user,
        storageBackend: res.storage,
        lastSyncAt: 0,
      };
      setPassword('');
      await onAuthSuccess(nextSession, mode === 'register');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '操作失败，请稍后再试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async (clearLocal: boolean) => {
    setSubmitting(true);
    try {
      if (session) {
        await apiLogout(session.token).catch(() => undefined);
      }
      await onLogout(clearLocal);
      setConfirmClearLogout(false);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const syncLabel =
    syncStatus === 'syncing'
      ? '正在同步云端…'
      : syncStatus === 'synced'
        ? '已与云端同步'
        : syncStatus === 'offline'
          ? '当前离线 · 已暂存本机'
          : syncStatus === 'error'
            ? '上次同步未完成'
            : '仅保存在本机';

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-[#3B2F2A]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="云端手账账号"
    >
      <div className="animate-sheet-up relative w-full max-w-[440px] max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#FAF6F0] border border-[#EAE0D2] shadow-2xl">
        {/* Header */}
        <header className="sticky top-0 z-10 flex items-center justify-between px-5 py-3.5 bg-[#FFFDF9]/95 backdrop-blur-md border-b border-[#EAE0D2]">
          <div className="flex items-center gap-2">
            <Cloud size={18} className="text-[#E47D55]" />
            <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A]">
              云端手账同步
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭云端账号弹窗"
            className="w-8 h-8 rounded-full bg-[#FAF6F0] border border-[#EAE0D2] flex items-center justify-center text-[#6B5B53]"
          >
            <X size={16} />
          </button>
        </header>

        <div className="p-5 space-y-4 safe-bottom">
          {!session ? (
            <>
              {/* Hero Welcome */}
              <div className="paper-card rounded-2xl p-4 flex items-center gap-3.5">
                <div className="shrink-0 w-12 h-12 rounded-2xl bg-[#FDF0E9] border border-[#F4C8B3] flex items-center justify-center">
                  <BrandBowlLogo size={34} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#3B2F2A]">换手机也不怕丢手账</div>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#8C7C72]">
                    平时断网照常记录，登录后自动同步照片、打分与想吃清单到云端。
                  </p>
                </div>
              </div>

              {/* Login / Register Tabs */}
              <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#F2EAE0] p-1 border border-[#EAE0D2]">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setFormError(null);
                  }}
                  className={`rounded-xl py-2 text-xs font-bold transition-all ${
                    mode === 'login' ? 'bg-[#FFFDF9] text-[#E47D55] shadow-xs' : 'text-[#8C7C72]'
                  }`}
                >
                  登录找回手账
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setFormError(null);
                  }}
                  className={`rounded-xl py-2 text-xs font-bold transition-all ${
                    mode === 'register'
                      ? 'bg-[#FFFDF9] text-[#E47D55] shadow-xs'
                      : 'text-[#8C7C72]'
                  }`}
                >
                  注册新账号
                </button>
              </div>

              {formError && (
                <div className="rounded-2xl bg-[#FAEEF0] border border-[#EFCFD4] px-3.5 py-2.5 text-xs text-[#B45664]">
                  {formError}
                </div>
              )}

              <form onSubmit={handleSubmit} className="paper-card rounded-[22px] p-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">用户名</label>
                  <input
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="2~24 位字母、数字或中文"
                    className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 text-[16px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                  />
                </div>

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">
                      手账昵称 <span className="font-normal text-[#8C7C72]">（选填）</span>
                    </label>
                    <input
                      type="text"
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      placeholder="例如：爱吃溏心蛋的小绢"
                      className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 text-[16px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-[#3B2F2A] mb-1.5">密码</label>
                  <input
                    type="password"
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 6 位密码"
                    className="w-full rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] px-3.5 py-2.5 text-[16px] text-[#3B2F2A] placeholder:text-[#B5A79D] focus:outline-none focus:border-[#E47D55]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-2xl bg-[#E47D55] py-3 text-sm font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.32)] active:scale-[0.98] transition-transform disabled:opacity-55"
                >
                  {submitting
                    ? '正在连接云端…'
                    : mode === 'register'
                      ? '注册并同步我的手账'
                      : '登录并恢复我的手账'}
                </button>
              </form>

              <p className="text-[11px] leading-relaxed text-[#8C7C72] text-center px-2">
                登录不会覆盖当前手机里已经记录的真实手账，系统会自动与云端双向合并。
              </p>
            </>
          ) : (
            <>
              {/* Logged-in User Card */}
              <div className="paper-card rounded-[22px] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-full bg-[#FDF0E9] border-2 border-[#F4C8B3] flex items-center justify-center font-serif-jp text-lg font-bold text-[#E47D55] shrink-0">
                      {session.user.nickname.slice(0, 1)}
                    </div>
                    <div className="min-w-0">
                      <div className="font-serif-jp text-base font-bold text-[#3B2F2A] truncate">
                        {session.user.nickname}
                      </div>
                      <div className="text-xs text-[#8C7C72] truncate">
                        @{session.user.username}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                      syncStatus === 'synced'
                        ? 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]'
                        : syncStatus === 'syncing'
                          ? 'bg-[#FDF6E3] text-[#B17D1E] border-[#EFE0B3]'
                          : 'bg-[#FAEEF0] text-[#B45664] border-[#EFCFD4]'
                    }`}
                  >
                    {syncStatus === 'offline' ? (
                      <CloudOff size={12} />
                    ) : syncStatus === 'syncing' ? (
                      <RefreshCw size={12} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={12} />
                    )}
                    {syncLabel}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 paper-dashed text-xs">
                  <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5">
                    <div className="text-[10.5px] text-[#8C7C72]">云端引擎</div>
                    <div className="mt-0.5 font-semibold text-[#3B2F2A] inline-flex items-center gap-1">
                      <Sparkles size={12} className="text-[#E47D55]" />
                      {session.storageBackend === 'disk'
                        ? '云端 SQLite + 持久卷'
                        : session.storageBackend === 'r2'
                          ? 'Cloudflare D1 + R2'
                          : 'Cloudflare D1 云存储'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5">
                    <div className="text-[10.5px] text-[#8C7C72]">待同步变更</div>
                    <div className="mt-0.5 font-semibold text-[#3B2F2A]">
                      {pendingCount === 0 ? '全部已上云' : `${pendingCount} 条待上传`}
                    </div>
                  </div>
                </div>

                {session.lastSyncAt > 0 && (
                  <p className="text-[11px] text-[#8C7C72] flex items-center gap-1.5">
                    <ShieldCheck size={13} className="text-[#7F9E82]" />
                    最近同步：{new Date(session.lastSyncAt).toLocaleString('zh-CN')}
                  </p>
                )}

                {lastError && (
                  <div className="rounded-xl bg-[#FAEEF0] border border-[#EFCFD4] px-3 py-2 text-xs text-[#B45664]">
                    {lastError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={onManualSync}
                  disabled={syncStatus === 'syncing'}
                  className="w-full rounded-2xl bg-[#E47D55] py-3 text-sm font-bold text-[#FFFDF9] shadow-[0_6px_16px_rgba(228,125,85,0.3)] inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-55"
                >
                  <RefreshCw size={15} className={syncStatus === 'syncing' ? 'animate-spin' : ''} />
                  {syncStatus === 'syncing' ? '正在双向同步…' : '立即同步云端手账'}
                </button>
              </div>

              {/* Logout Section */}
              <div className="paper-card rounded-2xl p-3.5 space-y-2.5">
                {!confirmClearLogout ? (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleSignOut(false)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B5B53] hover:text-[#3B2F2A]"
                    >
                      <LogOut size={14} />
                      退出登录（保留本机手账）
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearLogout(true)}
                      className="text-[11px] font-medium text-[#A34756] underline underline-offset-2"
                    >
                      换人使用清空本机
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2 text-xs">
                    <p className="text-[#9E4250]">
                      退出并清空这台手机上的本地副本（云端数据不会删，下次登录可完整找回）？
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClearLogout(false)}
                        className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1 text-[#6B5B53]"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSignOut(true)}
                        className="rounded-full bg-[#D95D48] px-3.5 py-1 text-white font-bold"
                      >
                        确认退出并清空
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
