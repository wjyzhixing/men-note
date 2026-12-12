import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Clock,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { getSpaceSummary } from '../db/database';
import type { CloudSession, SyncStatus } from '../types/noodle';
import { apiLogin, apiLogout, apiRegister } from '../services/api';
import { BrandBowlLogo } from './icons/NoodleIcons';

interface CloudAccountModalProps {
  open: boolean;
  session: CloudSession | null;
  syncStatus: SyncStatus;
  pendingCount: number;
  pendingRevokeCount: number;
  conflictCount: number;
  lastError: string | null;
  onClose: () => void;
  onAuthSuccess: (session: CloudSession, isNewUser: boolean) => Promise<void>;
  onManualSync: () => Promise<void>;
  onOpenConflicts: () => void;
  onLogout: (clearLocalData: boolean) => Promise<void>;
}

export const CloudAccountModal: React.FC<CloudAccountModalProps> = ({
  open,
  session,
  syncStatus,
  pendingCount,
  pendingRevokeCount,
  conflictCount,
  lastError,
  onClose,
  onAuthSuccess,
  onManualSync,
  onOpenConflicts,
  onLogout,
}) => {
  const isLocked = Boolean(session?.sessionLocked);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmClearLogout, setConfirmClearLogout] = useState(false);
  const [spaceSummary, setSpaceSummary] = useState<{
    realEntries: number;
    realWishes: number;
    trashedCount: number;
    pendingOps: number;
    pendingRevokes: number;
    conflictCount: number;
    hasDraft: boolean;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setMode('login');
      setFormError(null);
      setConfirmClearLogout(false);
      if (session?.sessionLocked && session.user.username) {
        setUsername(session.user.username);
      }
      if (session) {
        getSpaceSummary().then(setSpaceSummary).catch(() => undefined);
      }
    }
  }, [open, session]);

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
        sessionLocked: false,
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
      if (session?.token) {
        await apiLogout(session.token).catch(() => undefined);
      }
      await onLogout(clearLocal);
      setConfirmClearLogout(false);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  // R3: Honest 7-state sync label — NEVER claims "已上云" when pending/conflict/error/auth-expired/offline
  const syncMeta = (() => {
    if (syncStatus === 'syncing') {
      return {
        label: '正在同步…',
        cls: 'bg-[#FDF6E3] text-[#B17D1E] border-[#EFE0B3]',
        icon: <RefreshCw size={12} className="animate-spin" />,
      };
    }
    if (syncStatus === 'conflict' || conflictCount > 0) {
      return {
        label: `有 ${conflictCount} 条冲突待处理`,
        cls: 'bg-[#FFF7ED] text-[#B7791F] border-[#F0D6A8]',
        icon: <AlertTriangle size={12} />,
      };
    }
    if (syncStatus === 'auth-expired' || isLocked) {
      return {
        label: '登录过期 · 已锁定',
        cls: 'bg-[#FAEEF0] text-[#B45664] border-[#EFCFD4]',
        icon: <Lock size={12} />,
      };
    }
    if (syncStatus === 'offline') {
      return {
        label: pendingCount > 0 ? `离线 · ${pendingCount} 条待传` : '当前离线',
        cls: 'bg-[#F4ECE1] text-[#7A6A5B] border-[#DFD2C0]',
        icon: <CloudOff size={12} />,
      };
    }
    if (syncStatus === 'error') {
      return {
        label: '同步失败 · 待重试',
        cls: 'bg-[#FAEEF0] text-[#B45664] border-[#EFCFD4]',
        icon: <AlertTriangle size={12} />,
      };
    }
    if (syncStatus === 'pending' || pendingCount > 0 || pendingRevokeCount > 0) {
      return {
        label: `${Math.max(pendingCount, pendingRevokeCount)} 条待上传`,
        cls: 'bg-[#FDF6E3] text-[#B17D1E] border-[#EFE0B3]',
        icon: <Clock size={12} />,
      };
    }
    if (syncStatus === 'synced') {
      return {
        label: '全部已上云',
        cls: 'bg-[#EEF4EE] text-[#4E7552] border-[#CBE0CD]',
        icon: <CheckCircle2 size={12} />,
      };
    }
    return {
      label: '仅保存在本机',
      cls: 'bg-[#F4ECE1] text-[#7A6A5B] border-[#DFD2C0]',
      icon: <CloudOff size={12} />,
    };
  })();

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-[#3B2F2A]/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="云端手账账号"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up relative w-full max-w-[440px] max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#FAF6F0] border border-[#EAE0D2] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sticky top-0 z-10 flex items-center justify-between px-5 py-3.5 bg-[#FFFDF9]/95 backdrop-blur-md border-b border-[#EAE0D2]">
          <div className="flex items-center gap-2">
            <Cloud size={18} className="text-[#E47D55]" />
            <h2 className="font-serif-jp text-[16px] font-bold text-[#3B2F2A]">
              云端手账与安全空间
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
          {!session || isLocked ? (
            <>
              {isLocked && session ? (
                <div className="rounded-2xl bg-[#FFF8EB] border border-[#F0D6A8] p-3.5 space-y-1.5 text-xs text-[#6B4B19]">
                  <div className="font-bold flex items-center gap-1.5">
                    <Lock size={14} className="text-[#B7791F]" />
                    <span>账号 @{session.user.username} 登录已过期</span>
                  </div>
                  <p className="leading-relaxed">
                    你的本机手账已安全锁定在专属空间，并未丢失也没有暴露给游客空间。重新输入密码即可恢复云端同步。
                  </p>
                </div>
              ) : (
                <div className="paper-card rounded-2xl p-4 flex items-center gap-3.5">
                  <div className="shrink-0 w-12 h-12 rounded-2xl bg-[#FDF0E9] border border-[#F4C8B3] flex items-center justify-center">
                    <BrandBowlLogo size={34} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#3B2F2A]">多账号空间隔离 · 换机不丢</div>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#8C7C72]">
                      每个账号在本机独立隔离；游客记录登录时由你决定是否合并，默认全部仅自己可见。
                    </p>
                  </div>
                </div>
              )}

              {!isLocked && (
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
              )}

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

                {!isLocked && mode === 'register' && (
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
                    ? '正在验证身份…'
                    : isLocked
                      ? '重新登录并解锁同步'
                      : mode === 'register'
                        ? '注册并开启云端空间'
                        : '登录我的云端空间'}
                </button>
              </form>

              {isLocked && (
                <button
                  type="button"
                  onClick={() => handleSignOut(false)}
                  className="w-full py-2 text-xs text-[#8C7C72] underline"
                >
                  暂不登录，切回游客空间（保留锁定副本）
                </button>
              )}
            </>
          ) : (
            <>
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
                    className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${syncMeta.cls}`}
                  >
                    {syncMeta.icon}
                    {syncMeta.label}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 paper-dashed text-xs">
                  <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5">
                    <div className="text-[10.5px] text-[#8C7C72]">同步协议 & 存储</div>
                    <div className="mt-0.5 font-semibold text-[#3B2F2A] inline-flex items-center gap-1">
                      <Sparkles size={12} className="text-[#E47D55]" />
                      {session.storageBackend === 'disk'
                        ? 'v2 · SQLite'
                        : session.storageBackend === 'r2'
                          ? 'v2 · D1 + R2'
                          : 'v2 · Cloudflare D1'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] p-2.5">
                    <div className="text-[10.5px] text-[#8C7C72]">待同步队列</div>
                    <div className="mt-0.5 font-semibold text-[#3B2F2A]">
                      {conflictCount > 0
                        ? `${conflictCount} 条冲突待定`
                        : pendingCount === 0 && pendingRevokeCount === 0
                          ? '队列已清空'
                          : `${pendingCount} 条变更${pendingRevokeCount > 0 ? `（含 ${pendingRevokeCount} 撤回）` : ''}`}
                    </div>
                  </div>
                </div>

                {conflictCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenConflicts();
                    }}
                    className="w-full rounded-xl bg-[#FFF8EB] border border-[#F0D6A8] px-3 py-2.5 text-xs text-[#8A5A12] font-semibold flex items-center justify-between"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <AlertTriangle size={14} className="text-[#B7791F]" />
                      有 {conflictCount} 条多端编辑冲突需要你确认
                    </span>
                    <span className="underline">去处理 →</span>
                  </button>
                )}

                {pendingRevokeCount > 0 && (
                  <div className="rounded-xl bg-[#FFF8EB] border border-[#F0D6A8] px-3 py-2 text-[11px] text-[#8A5A12]">
                    有 {pendingRevokeCount} 条公开评价撤回请求等待联网上传，下次同步将优先执行。
                  </div>
                )}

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
                  {syncStatus === 'syncing' ? '正在同步云端…' : '立即同步云端手账'}
                </button>
              </div>

              {/* R2 Logout: Retain-locked vs Wipe-confirmed */}
              <div className="paper-card rounded-2xl p-3.5 space-y-2.5">
                {!confirmClearLogout ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleSignOut(false)}
                      className="w-full py-2.5 px-3 rounded-xl bg-[#FAF6F0] border border-[#EAE0D2] text-left flex items-center justify-between text-xs font-semibold text-[#3B2F2A]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <LogOut size={14} className="text-[#6B5B53]" />
                        退出并锁定本机副本（推荐）
                      </span>
                      <span className="text-[10px] text-[#8C7C72]">切回游客视图</span>
                    </button>
                    <p className="text-[10.5px] text-[#8C7C72] px-1">
                      退出后界面立即切回游客空间并清空内存照片缓存；你的本机副本仍加密隔离在专属空间，他人不可见。
                    </p>
                    <div className="pt-1 text-right">
                      <button
                        type="button"
                        onClick={() => setConfirmClearLogout(true)}
                        className="text-[11px] font-medium text-[#A34756] underline underline-offset-2"
                      >
                        换人使用 / 清空本机缓存
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] p-3 text-[#9F1239] space-y-1.5">
                      <p className="font-bold">确认彻底清除该账号在这台设备上的本地缓存？</p>
                      {spaceSummary && (
                        <p className="text-[11px] leading-relaxed">
                          将清除本机 {spaceSummary.realEntries} 碗记录、{spaceSummary.realWishes} 条想吃
                          {spaceSummary.trashedCount > 0 ? `、${spaceSummary.trashedCount} 条回收站` : ''}
                          {spaceSummary.hasDraft ? ' 及未保存草稿' : ''}（云端已同步数据不受影响）。
                        </p>
                      )}
                      {(pendingCount > 0 || pendingRevokeCount > 0) && (
                        <p className="text-[11px] font-bold text-[#BE123C]">
                          警告：当前仍有 {pendingCount} 条未上传修改
                          {pendingRevokeCount > 0
                            ? `（含 ${pendingRevokeCount} 条公开评价撤回请求！）`
                            : ''}
                          ，清空后这些离线操作将无法同步到云端！强烈建议先联网同步后再清空。
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClearLogout(false)}
                        className="rounded-full bg-[#FAF6F0] border border-[#EAE0D2] px-3 py-1.5 text-[#6B5B53]"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSignOut(true)}
                        className="rounded-full bg-[#D95D48] px-3.5 py-1.5 text-white font-bold"
                      >
                        仍要退出并清空本机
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
