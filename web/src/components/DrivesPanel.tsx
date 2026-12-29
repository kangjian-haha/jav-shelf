import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CopyCheck,
  Edit3,
  FolderOpen,
  FolderPlus,
  FolderSync,
  HardDrive,
  RefreshCw,
  ScanLine,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import { api, formatBytes } from '../api/client';
import type { DriveRecord, DriveRelocatePreview, MovieSummary, ScanProgress } from '../types';
import { DuplicatesPanel } from './DuplicatesPanel';

interface DrivesPanelProps {
  drives: DriveRecord[];
  initialSubTab?: 'drives' | 'duplicates';
  onOpenMovie: (movie: MovieSummary, originRect?: DOMRect) => void;
  onQuickPlay: (movie: MovieSummary) => void;
  onChanged: () => void;
  onNotify: (msg: string) => void;
}

export function DrivesPanel({
  drives,
  initialSubTab = 'drives',
  onOpenMovie,
  onQuickPlay,
  onChanged,
  onNotify,
}: DrivesPanelProps) {
  const [subTab, setSubTab] = useState<'drives' | 'duplicates'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [name, setName] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [autoWatch, setAutoWatch] = useState(true);
  const [preferLocalNfo, setPreferLocalNfo] = useState(true);
  const [adding, setAdding] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);

  // Directory migration modal state
  const [relocateDrive, setRelocateDrive] = useState<DriveRecord | null>(null);
  const [relocatePath, setRelocatePath] = useState('');
  const [relocateName, setRelocateName] = useState('');
  const [relocateScanAfter, setRelocateScanAfter] = useState(false);
  const [relocatePreview, setRelocatePreview] = useState<DriveRelocatePreview | null>(null);
  const [relocateError, setRelocateError] = useState<string | null>(null);
  const [checkingRelocate, setCheckingRelocate] = useState(false);
  const [relocating, setRelocating] = useState(false);

  // Inline drive rename state
  const [editingDriveId, setEditingDriveId] = useState<string | null>(null);
  const [editingNameDraft, setEditingNameDraft] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  useEffect(() => {
    if (!relocateDrive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRelocateDrive(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [relocateDrive]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const poll = async () => {
      try {
        const p = await api.getScanProgress();
        setProgress(p);
        if (!p.running && p.lastFinishedAt) {
          onChanged();
        }
      } catch {
        // ignore
      }
    };
    void poll();
    timer = setInterval(() => void poll(), 2000);
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [onChanged]);

  const handlePickFolder = async () => {
    if (window.javShelfDesktop?.pickFolder) {
      const picked = await window.javShelfDesktop.pickFolder();
      if (picked) setRootPath(picked);
    }
  };

  const handleAddDrive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rootPath.trim()) {
      onNotify('请填写或选择影片文件夹路径');
      return;
    }
    setAdding(true);
    try {
      await api.addDrive({
        name: name.trim() || undefined,
        rootPath: rootPath.trim(),
        autoWatch,
        preferLocalNfo,
        scanImmediately: true,
      });
      setName('');
      setRootPath('');
      onChanged();
      onNotify('已添加硬盘目录并开始只读扫描（不会改动原文件）');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '添加失败');
    } finally {
      setAdding(false);
    }
  };

  const handleRefreshStatus = async () => {
    await api.refreshDrives();
    onChanged();
    onNotify('已刷新全部移动硬盘的在线状态与盘符关联');
  };

  const handleScanAll = async () => {
    await api.scanAllDrives();
    onNotify('已开始扫描所有在线硬盘');
  };

  const handleScanOne = async (drive: DriveRecord) => {
    try {
      await api.scanDrive(drive.id);
      onNotify(`开始扫描「${drive.name}」`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '扫描失败');
    }
  };

  const handleDelete = async (drive: DriveRecord) => {
    if (!window.confirm(`确定从片库中移除「${drive.name}」的索引吗？（不会删除硬盘上的任何实际视频文件）`)) {
      return;
    }
    await api.deleteDrive(drive.id);
    onChanged();
    onNotify(`已移除「${drive.name}」索引`);
  };

  const handleToggleOption = async (drive: DriveRecord, field: 'autoWatch' | 'preferLocalNfo') => {
    await api.updateDrive(drive.id, { [field]: !drive[field] });
    onChanged();
  };

  const startRenameDrive = (drive: DriveRecord) => {
    setEditingDriveId(drive.id);
    setEditingNameDraft(drive.name);
  };

  const cancelRenameDrive = () => {
    setEditingDriveId(null);
    setEditingNameDraft('');
  };

  const handleSaveRenameDrive = async (drive: DriveRecord) => {
    const cleanName = editingNameDraft.trim();
    if (!cleanName) {
      onNotify('硬盘显示名称不能为空');
      return;
    }
    if (cleanName === drive.name) {
      cancelRenameDrive();
      return;
    }
    if (savingRename) return;
    setSavingRename(true);
    try {
      await api.updateDrive(drive.id, { name: cleanName });
      cancelRenameDrive();
      onChanged();
      onNotify(`已将硬盘名称修改为「${cleanName}」`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '修改名称失败');
    } finally {
      setSavingRename(false);
    }
  };

  const openRelocateModal = (drive: DriveRecord) => {
    setRelocateDrive(drive);
    setRelocatePath(drive.rootPath);
    setRelocateName(drive.name);
    setRelocateScanAfter(false);
    setRelocatePreview(null);
    setRelocateError(null);
  };

  const runRelocatePreview = async (driveId: string, candidatePath: string) => {
    const clean = candidatePath.trim();
    if (!clean) {
      setRelocatePreview(null);
      setRelocateError(null);
      return;
    }
    setCheckingRelocate(true);
    setRelocateError(null);
    try {
      const res = await api.previewRelocateDrive(driveId, clean);
      setRelocatePreview(res);
    } catch (err) {
      setRelocatePreview(null);
      setRelocateError(err instanceof Error ? err.message : '路径检测失败');
    } finally {
      setCheckingRelocate(false);
    }
  };

  const handlePickRelocateFolder = async () => {
    if (!relocateDrive || !window.javShelfDesktop?.pickFolder) return;
    const picked = await window.javShelfDesktop.pickFolder();
    if (picked) {
      setRelocatePath(picked);
      void runRelocatePreview(relocateDrive.id, picked);
    }
  };

  const handleConfirmRelocate = async () => {
    if (!relocateDrive || !relocatePath.trim() || relocating) return;
    setRelocating(true);
    setRelocateError(null);
    try {
      const res = await api.relocateDrive(relocateDrive.id, {
        newRootPath: relocatePath.trim(),
        newName: relocateName.trim() || relocateDrive.name,
        scanAfter: relocateScanAfter,
      });
      setRelocateDrive(null);
      onChanged();
      onNotify(
        res.totalFiles > 0
          ? `已迁移「${res.drive.name}」至新目录（匹配 ${res.matchedFiles}/${res.totalFiles} 个文件，已保留全部元数据）`
          : `已迁移「${res.drive.name}」至新目录`,
      );
    } catch (err) {
      setRelocateError(err instanceof Error ? err.message : '迁移目录失败');
    } finally {
      setRelocating(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>多移动硬盘与重复核查</h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            严格只读原文件，不重命名、不移动；移动硬盘拔掉后仍可离线浏览海报墙
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <div className="taxonomy-tabs" style={{ margin: 0 }}>
            <button
              type="button"
              className={`taxonomy-tab ${subTab === 'drives' ? 'active' : ''}`}
              onClick={() => setSubTab('drives')}
            >
              <HardDrive size={14} /> 硬盘目录
            </button>
            <button
              type="button"
              className={`taxonomy-tab ${subTab === 'duplicates' ? 'active' : ''}`}
              onClick={() => setSubTab('duplicates')}
            >
              <CopyCheck size={14} /> 重复影片核查
            </button>
          </div>
          {subTab === 'drives' && (
            <>
              <button className="btn btn-secondary btn-sm" onClick={() => void handleRefreshStatus()}>
                <RefreshCw size={14} /> 检测插拔
              </button>
              <button className="btn btn-primary btn-sm" disabled={progress?.running} onClick={() => void handleScanAll()}>
                <ScanLine size={14} /> 扫描全部在线硬盘
              </button>
            </>
          )}
        </div>
      </div>

      {subTab === 'duplicates' ? (
        <DuplicatesPanel
          onOpenMovie={onOpenMovie}
          onQuickPlay={onQuickPlay}
          onNotify={onNotify}
        />
      ) : (
        <>

      {progress?.running && (
        <div className="panel-card" style={{ borderColor: 'var(--border-strong)', background: 'var(--accent-amber-soft)' }}>
          <div style={{ fontWeight: 600, color: 'var(--accent-amber)' }}>
            正在扫描：{progress.driveName}
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-primary)', marginTop: 4 }}>
            已检查 {progress.scannedFiles} 个视频文件 · 新增 {progress.addedMovies} 部影片 · 更新 {progress.updatedFiles} 个文件
          </div>
        </div>
      )}

      {/* Add Drive Form */}
      <form className="panel-card" onSubmit={(e) => void handleAddDrive(e)}>
        <div style={{ fontWeight: 600, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 7 }}>
          <FolderPlus size={16} color="var(--accent-amber)" />
          添加本地文件夹 / 移动硬盘目录
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(160px, 240px) 1fr auto', gap: 10 }}>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="硬盘别名（如：WD 4TB 01）"
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input mono"
              value={rootPath}
              onChange={(e) => setRootPath(e.target.value)}
              placeholder="例如 E:\Videos 或 /mnt/hdd1"
              style={{ flex: 1 }}
            />
            {window.javShelfDesktop?.isElectron && (
              <button type="button" className="btn btn-secondary" onClick={() => void handlePickFolder()}>
                选择目录
              </button>
            )}
          </div>
          <button type="submit" className="btn btn-primary" disabled={adding}>
            {adding ? '添加中...' : '添加并扫描'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 20, marginTop: 12, fontSize: 13, color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={autoWatch} onChange={(e) => setAutoWatch(e.target.checked)} />
            自动监听新下载的影片并入库
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={preferLocalNfo} onChange={(e) => setPreferLocalNfo(e.target.checked)} />
            若同目录已有 .nfo 与封面，优先直接导入
          </label>
        </div>
      </form>

      {/* Drives List */}
      <div className="panel-grid">
        {drives.length === 0 ? (
          <div className="empty-state">
            <HardDrive size={34} color="var(--text-muted)" />
            <h2>尚未添加影片目录</h2>
            <p>把你存放影片的本地磁盘或移动硬盘目录添加进来，软件将以只读方式建立影库并自动刮削封面。</p>
          </div>
        ) : (
          drives.map((drive) => (
            <div key={drive.id} className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className={`status-dot ${drive.isOnline ? 'online' : 'offline'}`} />
                    {editingDriveId === drive.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveRenameDrive(drive);
                        }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                      >
                        <input
                          className="input"
                          value={editingNameDraft}
                          onChange={(e) => setEditingNameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') cancelRenameDrive();
                          }}
                          style={{ padding: '4px 10px', fontSize: 14, fontWeight: 600, width: 220 }}
                          autoFocus
                        />
                        <button
                          type="submit"
                          className="btn btn-primary btn-sm"
                          disabled={savingRename || !editingNameDraft.trim()}
                        >
                          <Check size={13} /> 保存
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={cancelRenameDrive}
                        >
                          <X size={13} /> 取消
                        </button>
                      </form>
                    ) : (
                      <>
                        <span style={{ fontSize: 16, fontWeight: 600 }}>{drive.name}</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '3px 6px' }}
                          title="修改硬盘显示名称"
                          onClick={() => startRenameDrive(drive)}
                        >
                          <Edit3 size={13} />
                        </button>
                      </>
                    )}
                    <span
                      className="badge"
                      style={{
                        background: drive.isOnline ? 'var(--accent-emerald-soft)' : 'rgba(255,255,255,0.08)',
                        color: drive.isOnline ? 'var(--accent-emerald)' : 'var(--text-muted)',
                      }}
                    >
                      {drive.isOnline ? '在线' : '离线'}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    {drive.rootPath}
                    {drive.volumeSerial ? ` · 卷序列号 ${drive.volumeSerial}` : ''}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={progress?.running}
                    onClick={() => openRelocateModal(drive)}
                    title="更换硬盘或文件夹路径，完整保留所有已刮削封面、评分、标签与收藏"
                  >
                    <FolderSync size={13} color="var(--accent)" />
                    迁移目录
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={!drive.isOnline || progress?.running}
                    onClick={() => void handleScanOne(drive)}
                  >
                    {drive.isOnline ? <ScanLine size={13} /> : <Unplug size={13} />}
                    立即扫描
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => void handleDelete(drive)}>
                    <Trash2 size={13} /> 移除索引
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 20, fontSize: 12.5, color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
                <span>影片数：<strong style={{ color: 'var(--text-primary)' }}>{drive.movieCount ?? 0}</strong></span>
                <span>占用空间：<strong style={{ color: 'var(--text-primary)' }}>{formatBytes(drive.totalSizeBytes ?? 0)}</strong></span>
                <span>上次扫描：{drive.lastScannedAt ? new Date(drive.lastScannedAt).toLocaleString() : '尚未扫描'}</span>
              </div>

              <div style={{ display: 'flex', gap: 18, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={drive.autoWatch}
                    onChange={() => void handleToggleOption(drive, 'autoWatch')}
                  />
                  自动监听新增
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={drive.preferLocalNfo}
                    onChange={() => void handleToggleOption(drive, 'preferLocalNfo')}
                  />
                  复用本地 .nfo
                </label>
              </div>
            </div>
          ))
        )}
      </div>
        </>
      )}

      {relocateDrive &&
        createPortal(
          <div
            className="modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setRelocateDrive(null);
            }}
          >
            <div className="studio-norm-modal drive-relocate-modal" role="dialog" aria-modal="true">
              <div className="studio-norm-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <FolderSync size={18} color="var(--accent)" />
                  <div>
                    <h2 style={{ margin: 0, fontSize: 17 }}>迁移硬盘目录路径</h2>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      仅更新目录指向与卷序列号，完整保留所有封面、剧照、评分、收藏与标签（不会移动硬盘文件）
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="关闭"
                  onClick={() => setRelocateDrive(null)}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="studio-norm-body">
                <div className="drive-relocate-field">
                  <label className="drive-relocate-label">当前路径</label>
                  <div className="drive-relocate-old mono">{relocateDrive.rootPath}</div>
                </div>

                <div className="drive-relocate-field">
                  <label className="drive-relocate-label">新的文件夹路径</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input mono"
                      value={relocatePath}
                      onChange={(e) => {
                        setRelocatePath(e.target.value);
                        setRelocatePreview(null);
                        setRelocateError(null);
                      }}
                      placeholder="例如 F:\Videos\JAV"
                      style={{ flex: 1 }}
                    />
                    {window.javShelfDesktop?.isElectron && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handlePickRelocateFolder()}
                      >
                        <FolderOpen size={14} /> 选择目录
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!relocatePath.trim() || checkingRelocate}
                      onClick={() => void runRelocatePreview(relocateDrive.id, relocatePath)}
                    >
                      {checkingRelocate ? '检测中...' : '检测匹配'}
                    </button>
                  </div>
                </div>

                <div className="drive-relocate-field">
                  <label className="drive-relocate-label">
                    硬盘显示名称
                    {relocatePreview?.suggestedName && relocatePreview.suggestedName !== relocateName && (
                      <button
                        type="button"
                        className="drive-relocate-suggest"
                        onClick={() => setRelocateName(relocatePreview.suggestedName)}
                      >
                        使用新盘推荐名：{relocatePreview.suggestedName}
                      </button>
                    )}
                  </label>
                  <input
                    className="input"
                    value={relocateName}
                    onChange={(e) => setRelocateName(e.target.value)}
                    placeholder="硬盘别名（可选修改）"
                  />
                </div>

                {relocateError && (
                  <div className="drive-relocate-alert is-error">
                    <AlertTriangle size={15} />
                    <span>{relocateError}</span>
                  </div>
                )}

                {relocatePreview && (
                  <div
                    className={`drive-relocate-alert ${
                      relocatePreview.totalFiles === 0 || relocatePreview.missingFiles === 0
                        ? 'is-ok'
                        : relocatePreview.matchedFiles > 0
                          ? 'is-warn'
                          : 'is-error'
                    }`}
                  >
                    {relocatePreview.totalFiles === 0 || relocatePreview.missingFiles === 0 ? (
                      <CheckCircle2 size={16} />
                    ) : (
                      <AlertTriangle size={16} />
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                      {relocatePreview.totalFiles === 0 ? (
                        <span>目标目录有效，当前索引内暂无已关联视频文件。</span>
                      ) : relocatePreview.missingFiles === 0 ? (
                        <span>
                          已检测到全部 <strong className="mono">{relocatePreview.matchedFiles}/{relocatePreview.totalFiles}</strong> 个视频文件（{relocatePreview.totalMovies} 部影片）完全匹配！迁移后可直接播放并保留全部数据。
                        </span>
                      ) : relocatePreview.matchedFiles > 0 ? (
                        <span>
                          检测到 <strong className="mono">{relocatePreview.matchedFiles}/{relocatePreview.totalFiles}</strong> 个视频文件匹配，另有 <strong className="mono">{relocatePreview.missingFiles}</strong> 个未找到（请确认是否还在复制中，或目录层级是否正确）。
                        </span>
                      ) : (
                        <span>
                          目标目录下未匹配到原有的 <strong className="mono">{relocatePreview.totalFiles}</strong> 个视频文件，请确认是否选错层级（例如多选或少选了一层子文件夹）。
                        </span>
                      )}

                      {relocatePreview.volumeInfo.volumeSerial && (
                        <span style={{ fontSize: 11.5, opacity: 0.85 }} className="mono">
                          新卷标：{relocatePreview.volumeInfo.volumeLabel || '无'} · 序列号 {relocatePreview.volumeInfo.volumeSerial}
                        </span>
                      )}

                      {relocatePreview.sampleMissing.length > 0 && (
                        <div className="drive-relocate-missing mono">
                          未找到示例：{relocatePreview.sampleMissing.slice(0, 3).join(' 、 ')}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={relocateScanAfter}
                    onChange={(e) => setRelocateScanAfter(e.target.checked)}
                  />
                  迁移完成后立即扫描新目录（若部分文件尚未复制完成，建议先取消勾选）
                </label>
              </div>

              <div className="studio-norm-footer">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setRelocateDrive(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!relocatePath.trim() || relocating || Boolean(relocateError)}
                  onClick={() => void handleConfirmRelocate()}
                >
                  <FolderSync size={14} />
                  {relocating ? '正在迁移...' : '确认迁移目录'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
