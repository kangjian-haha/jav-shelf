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
  progress: ScanProgress | null;
  initialSubTab?: 'drives' | 'duplicates';
  onOpenMovie: (movie: MovieSummary, originRect?: DOMRect) => void;
  onQuickPlay: (movie: MovieSummary) => void;
  onChanged: () => void;
  onNotify: (msg: string) => void;
}

export function DrivesPanel({
  drives,
  progress,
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
    <div className="drives-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>硬盘管理</h1>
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

      {progress?.error && <div role="alert" style={{ color: 'var(--accent-crimson)' }}>扫描失败：{progress.error}</div>}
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
      <form className="panel-card drive-add-form" onSubmit={(e) => void handleAddDrive(e)}>
        <div style={{ fontWeight: 600, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 7 }}>
          <FolderPlus size={16} color="var(--accent-amber)" />
          添加本地文件夹 / 移动硬盘目录
        </div>
        <div className="drive-add-fields">
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="硬盘别名（如：WD 4TB 01）"
          />
          <div className="drive-add-path">
            <input
              className="input mono"
              value={rootPath}
              onChange={(e) => setRootPath(e.target.value)}
              placeholder="例如 E:\Videos 或 /mnt/hdd1"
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

        <div style={{ display: 'flex', gap: '8px 20px', marginTop: 12, fontSize: 13, color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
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

      {drives.length === 0 ? (
        <div className="empty-state">
          <HardDrive size={34} color="var(--accent-amber)" />
          <h2>尚未添加影片目录</h2>
          <p>把你存放影片的本地磁盘或移动硬盘目录添加进来，软件将以只读方式建立影库并自动刮削封面。</p>
        </div>
      ) : (
        <div className="drive-table-wrap">
          <table className="drive-table" aria-label="硬盘目录">
            <thead>
              <tr>
                <th scope="col">目录 / 路径</th>
                <th scope="col" className="drive-status">状态</th>
                <th scope="col" className="drive-count">影片数</th>
                <th scope="col" className="drive-size">占用空间</th>
                <th scope="col" className="drive-date">上次扫描</th>
                <th scope="col" className="drive-option">自动监听</th>
                <th scope="col" className="drive-option">本地 NFO</th>
                <th scope="col" className="drive-actions">操作</th>
              </tr>
            </thead>
            <tbody>
              {drives.map((drive) => (
                <tr key={drive.id}>
                  <th scope="row">
                    {editingDriveId === drive.id ? (
                      <form
                        className="drive-rename"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveRenameDrive(drive);
                        }}
                      >
                        <input
                          className="input"
                          aria-label="硬盘显示名称"
                          value={editingNameDraft}
                          onChange={(e) => setEditingNameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') cancelRenameDrive();
                          }}
                          autoFocus
                        />
                        <button type="submit" className="btn btn-primary btn-sm" title="保存" aria-label="保存" disabled={savingRename || !editingNameDraft.trim()}>
                          <Check size={15} />
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" title="取消" aria-label="取消" onClick={cancelRenameDrive}>
                          <X size={15} />
                        </button>
                      </form>
                    ) : (
                      <div className="drive-identity">
                        <HardDrive size={16} color="var(--accent)" />
                        <strong title={drive.volumeSerial ? `${drive.name} · 卷序列号 ${drive.volumeSerial}` : drive.name}>
                          {drive.name}
                        </strong>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          title="修改硬盘显示名称"
                          aria-label={`修改硬盘显示名称：${drive.name}`}
                          onClick={() => startRenameDrive(drive)}
                        >
                          <Edit3 size={13} />
                        </button>
                        {drive.volumeSerial && (
                          <span className="drive-serial mono" title={`卷序列号 ${drive.volumeSerial}`}>#{drive.volumeSerial}</span>
                        )}
                      </div>
                    )}
                    <div className="drive-path mono" title={drive.rootPath}>{drive.rootPath}</div>
                  </th>
                  <td>
                    <span className="drive-state">
                      <span className={`status-dot ${drive.isOnline ? 'online' : 'offline'}`} />
                      {drive.isOnline ? '在线' : '离线'}
                    </span>
                  </td>
                  <td className="drive-count">{drive.movieCount}</td>
                  <td className="drive-size">{formatBytes(drive.totalSizeBytes ?? 0)}</td>
                  <td className="drive-date">
                    {drive.lastScannedAt
                      ? <time dateTime={drive.lastScannedAt}>{new Date(drive.lastScannedAt).toLocaleString()}</time>
                      : '尚未扫描'}
                  </td>
                  <td className="drive-option">
                    <input
                      type="checkbox"
                      aria-label={`自动监听新增：${drive.name}`}
                      title="自动监听新增"
                      checked={drive.autoWatch}
                      onChange={() => void handleToggleOption(drive, 'autoWatch')}
                    />
                  </td>
                  <td className="drive-option">
                    <input
                      type="checkbox"
                      aria-label={`复用本地 .nfo：${drive.name}`}
                      title="复用本地 .nfo 与封面"
                      checked={drive.preferLocalNfo}
                      onChange={() => void handleToggleOption(drive, 'preferLocalNfo')}
                    />
                  </td>
                  <td className="drive-actions">
                    <div>
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={!drive.isOnline || progress?.running}
                        title="立即扫描"
                        aria-label="立即扫描"
                        onClick={() => void handleScanOne(drive)}
                      >
                        {drive.isOnline ? <ScanLine size={14} color="var(--accent)" /> : <Unplug size={14} />}
                        <span>立即扫描</span>
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        disabled={progress?.running}
                        onClick={() => openRelocateModal(drive)}
                        aria-label="迁移目录"
                        title="迁移目录，保留封面、评分、标签与收藏"
                      >
                        <FolderSync size={14} />
                        <span>迁移目录</span>
                      </button>
                      <button
                        className="btn btn-ghost btn-sm drive-remove"
                        aria-label="移除索引"
                        title="移除索引，不删除原文件"
                        onClick={() => void handleDelete(drive)}
                      >
                        <Trash2 size={14} />
                        <span>移除索引</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
