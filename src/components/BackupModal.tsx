import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FileJson,
  HardDrive,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteBackupStagingBatch,
  getAllEntriesRaw,
  getAllWishesRaw,
  getBackupStagingBatches,
  loadDraft,
  updateSettings,
} from '../db/database';
import type { BackupStagingBatch, CloudSession } from '../types/noodle';
import {
  analyzeBackupImport,
  applyBackupImport,
  buildFullZipBackup,
  exportBackupToFile,
  parseBackupFile,
  triggerBlobDownload,
  type BackupDryRunAnalysis,
  type ZipBackupBuildResult,
} from '../utils/backup';

interface BackupModalProps {
  cloudSession: CloudSession | null;
  lastBackupAt?: number;
  onClose: () => void;
  onImported: (summaryMsg: string, triggerSync: boolean) => Promise<void> | void;
  onBackupDone: (ts: number) => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  cloudSession,
  lastBackupAt,
  onClose,
  onImported,
  onBackupDone,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [includeDraft, setIncludeDraft] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [incompleteResult, setIncompleteResult] = useState<ZipBackupBuildResult | null>(null);
  const [dryRun, setDryRun] = useState<BackupDryRunAnalysis | null>(null);
  const [conflictStrategy, setConflictStrategy] = useState<
    'keep-local' | 'overwrite-from-backup' | 'save-as-new'
  >('keep-local');
  const [importMode, setImportMode] = useState<'merge-active-space' | 'stage-local-only'>(
    'merge-active-space'
  );
  const [applying, setApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [stagingBatches, setStagingBatches] = useState<BackupStagingBatch[]>([]);

  const isLoggedIn = Boolean(cloudSession?.token && !cloudSession.sessionLocked);

  useEffect(() => {
    getBackupStagingBatches().then(setStagingBatches);
  }, []);

  const handleExportZip = async () => {
    setExporting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setIncompleteResult(null);
    setProgressMsg('正在清点你的真实手账与照片…');
    try {
      const [entries, wishes, draft] = await Promise.all([
        getAllEntriesRaw(),
        getAllWishesRaw(),
        loadDraft(),
      ]);
      const result = await buildFullZipBackup({
        entries,
        wishes,
        draft,
        includeDraft,
        includeTrashed: true,
        token: cloudSession?.token ?? null,
        onProgress: setProgressMsg,
      });

      if (result.missingMedia.length > 0) {
        // R6 pre-flight: warn user clearly instead of silently exporting broken backup
        setIncompleteResult(result);
        setProgressMsg(null);
        return;
      }

      triggerBlobDownload(result.blob, result.filename);
      const now = Date.now();
      await updateSettings({ lastBackupAt: now });
      onBackupDone(now);
      setSuccessMsg(
        `完整离线包已导出：${result.manifest.entryCount} 碗记录、${result.manifest.wishCount} 条想吃、${result.manifest.mediaCount} 张无损去重照片（含 SHA-256 校验）`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '打包离线备份失败');
    } finally {
      setExporting(false);
      setProgressMsg(null);
    }
  };

  const handleDownloadIncomplete = async () => {
    if (!incompleteResult) return;
    triggerBlobDownload(incompleteResult.blob, incompleteResult.filename);
    const now = Date.now();
    await updateSettings({ lastBackupAt: now });
    onBackupDone(now);
    setSuccessMsg(`已导出标注为不完整的离线包：${incompleteResult.filename}`);
    setIncompleteResult(null);
  };

  const handleExportLightJson = async () => {
    setErrorMsg(null);
    const [entries, wishes] = await Promise.all([getAllEntriesRaw(), getAllWishesRaw()]);
    exportBackupToFile(entries, wishes);
    const now = Date.now();
    await updateSettings({ lastBackupAt: now });
    onBackupDone(now);
    setSuccessMsg('轻量 JSON 备份已导出（不含离线打包照片，仅用于文字存档）');
  };

  const handlePickImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    setDryRun(null);
    setProgressMsg('正在校验备份包完整性并对比差异（不改动现有数据）…');
    try {
      const [bundle, existingEntries, existingWishes] = await Promise.all([
        parseBackupFile(file),
        getAllEntriesRaw(),
        getAllWishesRaw(),
      ]);
      const analysis = analyzeBackupImport(bundle, existingEntries, existingWishes);
      setDryRun(analysis);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '解析备份文件失败');
    } finally {
      setProgressMsg(null);
    }
  };

  const handleConfirmImport = async () => {
    if (!dryRun) return;
    setApplying(true);
    setErrorMsg(null);
    try {
      const mode = isLoggedIn ? importMode : 'merge-active-space';
      const res = await applyBackupImport(dryRun, {
        mode,
        conflictStrategy,
        importDraft: Boolean(dryRun.bundle.draft),
      });
      setDryRun(null);
      if (mode === 'stage-local-only') {
        const batches = await getBackupStagingBatches();
        setStagingBatches(batches);
        setSuccessMsg(
          `已将备份留存为本机隔离副本（${res.importedEntries} 碗 / ${res.importedWishes} 条想吃），不会上传云端`
        );
      } else {
        const msg = `恢复完成：导入 ${res.importedEntries} 碗记录、${res.importedWishes} 条想吃（所有记录均默认仅自己可见）`;
        setSuccessMsg(msg);
        await onImported(msg, isLoggedIn);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '恢复失败，请重试');
    } finally {
      setApplying(false);
    }
  };

  const handleDeleteStaging = async (id: string) => {
    await deleteBackupStagingBatch(id);
    setStagingBatches((prev) => prev.filter((b) => b.id !== id));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#FAF6F0] border border-[#EADBC8] shadow-2xl p-5 pb-7 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-[#FDF0E9] border border-[#F5D2C1] flex items-center justify-center">
              <Archive className="w-4 h-4 text-[#C65B32]" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[#3D2E25]">离线备份与安全恢复</h2>
              <p className="text-[11px] text-[#8C7A6B]">
                {lastBackupAt
                  ? `上次备份：${new Date(lastBackupAt).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                  : '完整 ZIP 打包文字 + 照片，换机或断网也能完整还原'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#EFE7DB] flex items-center justify-center text-[#7A6A5B]"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-3 py-2 text-[12px] text-[#BE123C]">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-xl bg-[#EEF4EE] border border-[#CBE0CD] px-3 py-2 text-[12px] text-[#3B5F40] flex items-start gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}
        {progressMsg && (
          <div className="rounded-xl bg-white border border-[#EADBC8] px-3 py-2.5 text-[12px] text-[#6B5A4E] flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#C65B32]" />
            <span>{progressMsg}</span>
          </div>
        )}

        {/* Export Section */}
        <div className="rounded-2xl bg-white border border-[#EADBC8] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-bold text-[#3D2E25]">导出我的手账</h3>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#F4ECE1] text-[#7A6A5B]">
              自动排除示例与登录凭证
            </span>
          </div>

          <label className="flex items-center gap-2 text-[12px] text-[#5C493C] cursor-pointer">
            <input
              type="checkbox"
              checked={includeDraft}
              onChange={(e) => setIncludeDraft(e.target.checked)}
              className="accent-[#C65B32]"
            />
            <span>一并包含当前未保存的手账草稿与回收站记录</span>
          </label>

          {incompleteResult && (
            <div className="rounded-xl bg-[#FFF8EB] border border-[#F0D6A8] p-3 space-y-2 text-[12px] text-[#6B4B19]">
              <div className="flex items-start gap-1.5">
                <AlertTriangle className="w-4 h-4 text-[#B7791F] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    有 {incompleteResult.missingMedia.length} 张云端照片未获取到
                  </p>
                  <p className="text-[11px] mt-0.5">
                    可能正处于离线状态或图片暂不可达。你可以联网后重试，或导出明确标为「不完整」的备份包。
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={handleExportZip}
                  className="px-3 py-1.5 rounded-full bg-white border border-[#E5D5C0] text-[11px] font-semibold"
                >
                  重新拉取
                </button>
                <button
                  type="button"
                  onClick={handleDownloadIncomplete}
                  className="px-3 py-1.5 rounded-full bg-[#B7791F] text-white text-[11px] font-semibold"
                >
                  导出不完整备份
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportZip}
              className="w-full py-2.5 rounded-full bg-[#C65B32] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>导出完整离线包（含所有照片 .zip）</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportLightJson}
              className="w-full py-2 rounded-full bg-[#FAF6F0] border border-[#E5D5C0] text-[#5C493C] text-[12px] font-medium flex items-center justify-center gap-1.5"
            >
              <FileJson className="w-3.5 h-3.5 text-[#8C7A6B]" />
              <span>仅导出轻量文本数据（.json）</span>
            </button>
          </div>
        </div>

        {/* Import / Dry-run Preview Section */}
        <div className="rounded-2xl bg-white border border-[#EADBC8] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-bold text-[#3D2E25]">从备份恢复（先预演再写入）</h3>
            <span className="text-[10px] text-[#8C7A6B]">支持 .zip / .json</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            onChange={handlePickImportFile}
            className="hidden"
          />

          {!dryRun ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-2.5 rounded-full border border-dashed border-[#C65B32] bg-[#FDF7F2] text-[#C65B32] text-[13px] font-semibold flex items-center justify-center gap-1.5"
            >
              <Upload className="w-4 h-4" />
              <span>选择备份文件预览差异</span>
            </button>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl bg-[#FAF6F0] border border-[#E5D5C0] p-3 text-[12px] space-y-1.5 text-[#4A3B31]">
                <p className="font-bold text-[#3D2E25]">
                  校验通过（{dryRun.bundle.format === 'zip-v2' ? '完整离线 ZIP' : '轻量 JSON'} ·{' '}
                  {dryRun.bundle.exportedAt.slice(0, 10)}）
                </p>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <span className="px-2 py-1 rounded-lg bg-[#EEF4EE] text-[#3B5F40]">
                    将新增：{dryRun.addedEntries.length} 碗 / {dryRun.addedWishes.length} 想吃
                  </span>
                  <span className="px-2 py-1 rounded-lg bg-white text-[#7A6A5B]">
                    完全相同跳过：{dryRun.unchangedEntries.length + dryRun.unchangedWishes.length} 条
                  </span>
                  <span className="px-2 py-1 rounded-lg bg-[#FFF8EB] text-[#9A6315]">
                    有差异冲突：{dryRun.conflictingEntries.length + dryRun.conflictingWishes.length} 条
                  </span>
                  <span className="px-2 py-1 rounded-lg bg-white text-[#7A6A5B]">
                    回收站：{dryRun.trashedCount} 条 · 缺图：{dryRun.missingMediaCount} 张
                  </span>
                </div>
              </div>

              {dryRun.conflictingEntries.length + dryRun.conflictingWishes.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#5C493C]">冲突条目处理方式：</p>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    {(
                      [
                        ['keep-local', '保留本机'],
                        ['overwrite-from-backup', '用备份覆盖'],
                        ['save-as-new', '另存新记录'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setConflictStrategy(val)}
                        className={`py-1.5 rounded-xl border font-medium ${
                          conflictStrategy === val
                            ? 'bg-[#FDF0E9] border-[#C65B32] text-[#C65B32]'
                            : 'bg-[#FAF6F0] border-[#E5D5C0] text-[#6B5A4E]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {isLoggedIn && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#5C493C]">当前已登录云端账号，请选择去向：</p>
                  <div className="grid grid-cols-1 gap-1.5 text-[12px]">
                    <button
                      type="button"
                      onClick={() => setImportMode('merge-active-space')}
                      className={`px-3 py-2 rounded-xl border text-left ${
                        importMode === 'merge-active-space'
                          ? 'bg-[#FDF0E9] border-[#C65B32] text-[#3D2E25]'
                          : 'bg-[#FAF6F0] border-[#E5D5C0] text-[#6B5A4E]'
                      }`}
                    >
                      <span className="font-semibold">合并到当前账号</span>
                      <span className="block text-[10px] text-[#8C7A6B]">
                        作为私密记录合并，联网后同步到云端（绝不自动公开）
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('stage-local-only')}
                      className={`px-3 py-2 rounded-xl border text-left ${
                        importMode === 'stage-local-only'
                          ? 'bg-[#FDF0E9] border-[#C65B32] text-[#3D2E25]'
                          : 'bg-[#FAF6F0] border-[#E5D5C0] text-[#6B5A4E]'
                      }`}
                    >
                      <span className="font-semibold">仅留本机隔离副本</span>
                      <span className="block text-[10px] text-[#8C7A6B]">
                        仅保存在当前浏览器暂存区，不混入也不上传云端账号
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDryRun(null)}
                  className="px-4 py-2 rounded-full border border-[#E5D5C0] text-[12px] text-[#6B5A4E]"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={handleConfirmImport}
                  className="flex-1 py-2 rounded-full bg-[#4D7452] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {applying && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>确认执行恢复</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Local-only staged backup copies */}
        {stagingBatches.length > 0 && (
          <div className="rounded-2xl bg-[#F4ECE1]/70 border border-[#EADBC8] p-3.5 space-y-2">
            <h3 className="text-[12px] font-bold text-[#5C493C] flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[#8C7A6B]" />
              <span>本机隔离备份副本（不上传云端）</span>
            </h3>
            {stagingBatches.map((batch) => (
              <div
                key={batch.id}
                className="flex items-center justify-between bg-white rounded-xl px-3 py-2 text-[12px]"
              >
                <div>
                  <p className="font-medium text-[#3D2E25]">{batch.label}</p>
                  <p className="text-[10px] text-[#8C7A6B]">
                    {batch.entryCount} 碗记录 · {batch.wishCount} 条想吃
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteStaging(batch.id)}
                  className="p-1.5 text-[#B45664]"
                  title="移除隔离副本"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
