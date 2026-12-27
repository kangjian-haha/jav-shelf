import { useEffect, useState } from 'react';
import { CopyCheck, FolderPlus, HardDrive, Unplug, RefreshCw, ScanLine, Trash2 } from 'lucide-react';
import { api, formatBytes } from '../api/client';
import type { DriveRecord, MovieSummary, ScanProgress } from '../types';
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`status-dot ${drive.isOnline ? 'online' : 'offline'}`} />
                    <span style={{ fontSize: 16, fontWeight: 600 }}>{drive.name}</span>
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

                <div style={{ display: 'flex', gap: 8 }}>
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
    </div>
  );
}
