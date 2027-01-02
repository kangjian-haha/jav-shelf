import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Film,
  Folder,
  HardDrive,
  Home,
  Unplug,
} from 'lucide-react';
import { api, formatBytes } from '../api/client';
import type { FolderBrowseResponse, MovieSummary } from '../types';
import { MovieCard } from './MovieCard';

interface FolderBrowserProps {
  initialDriveId?: string;
  onOpenMovie: (movie: MovieSummary, originRect?: DOMRect) => void;
  onQuickPlay: (movie: MovieSummary) => void;
  onNotify: (msg: string) => void;
}

export function FolderBrowser({
  initialDriveId = '',
  onOpenMovie,
  onQuickPlay,
  onNotify,
}: FolderBrowserProps) {
  const [driveId, setDriveId] = useState(initialDriveId);
  const [subPath, setSubPath] = useState('');
  const [data, setData] = useState<FolderBrowseResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const reqIdRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const res = await api.browseFolders(driveId || undefined, subPath || undefined);
      if (reqId !== reqIdRef.current) return;
      setData(res);
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      onNotify(err instanceof Error ? err.message : '加载目录树失败');
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [driveId, subPath, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const goParent = () => {
    if (!subPath) {
      setDriveId('');
      return;
    }
    const parts = subPath.split('/').filter(Boolean);
    parts.pop();
    setSubPath(parts.join('/'));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Breadcrumb Bar */}
      <div className="folder-breadcrumb-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {driveId && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={goParent}>
              <ArrowLeft size={13} /> 返回上级
            </button>
          )}
          <button
            type="button"
            className={`folder-crumb ${!driveId ? 'active' : ''}`}
            onClick={() => {
              setDriveId('');
              setSubPath('');
            }}
          >
            <Home size={13} /> 全部硬盘
          </button>

          {data?.drive && (
            <>
              <ChevronRight size={14} color="var(--text-muted)" />
              <button
                type="button"
                className={`folder-crumb ${!subPath ? 'active' : ''}`}
                onClick={() => setSubPath('')}
              >
                <HardDrive size={13} /> {data.drive.name}
              </button>
            </>
          )}

          {data?.breadcrumbs.map((b, i) => (
            <span key={b.path} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ChevronRight size={14} color="var(--text-muted)" />
              <button
                type="button"
                className={`folder-crumb ${i === data.breadcrumbs.length - 1 ? 'active' : ''}`}
                onClick={() => setSubPath(b.path)}
              >
                {b.name}
              </button>
            </span>
          ))}
        </div>

        {data?.mode === 'folder' && (
          <span style={{ fontSize: 12, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
            {data.folders.length} 个子目录 · {data.movies.length} 部直属影片
          </span>
        )}
      </div>

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>正在读取目录结构…</div>
      ) : !data ? null : data.mode === 'drives' ? (
        data.drives.length === 0 ? (
          <div className="empty-state">
            <HardDrive size={36} color="var(--text-muted)" />
            <h2>还没有添加硬盘目录</h2>
            <p>先在左侧「硬盘管理」添加本地文件夹或移动硬盘，即可按原始文件夹层级浏览。</p>
          </div>
        ) : (
          <div className="folder-grid">
            {data.drives.map((d) => (
              <button
                key={d.id}
                type="button"
                className="folder-tile drive-tile"
                onClick={() => {
                  setDriveId(d.id);
                  setSubPath('');
                }}
              >
                <div className="folder-tile-icon">
                  {d.isOnline ? (
                    <HardDrive size={26} color="var(--accent)" />
                  ) : (
                    <Unplug size={26} color="var(--text-muted)" />
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                  <div style={{ fontWeight: 700, fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {d.name}
                    </span>
                    <span className={`status-dot ${d.isOnline ? 'online' : 'offline'}`} />
                  </div>
                  <div
                    className="mono"
                    style={{
                      fontSize: 11.5,
                      color: 'var(--text-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      marginTop: 2,
                    }}
                  >
                    {d.rootPath}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {d.movieCount ?? 0} 部影片 · {formatBytes(d.totalSizeBytes ?? 0)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )
      ) : (
        <>
          {/* Child Subfolders */}
          {data.folders.length > 0 && (
            <div className="folder-grid">
              {data.folders.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className="folder-tile"
                  onClick={() => setSubPath(f.path)}
                >
                  <div className="folder-tile-icon">
                    <Folder size={24} color="var(--accent)" fill="var(--accent-soft)" />
                  </div>
                  <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div
                      style={{
                        fontWeight: 600,
                        fontSize: 13.5,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={f.name}
                    >
                      {f.name}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      {f.movieCount} 部影片 · {formatBytes(f.totalSizeBytes)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Direct Movies inside this folder */}
          {data.movies.length > 0 ? (
            <div>
              {data.folders.length > 0 && (
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 12 }}>
                  当前目录影片 ({data.movies.length})
                </div>
              )}
              <div className="movie-grid-landscape">
                {data.movies.map((movie) => (
                  <MovieCard
                    key={movie.id}
                    movie={movie}
                    viewMode="landscape"
                    selectMode={false}
                    selected={false}
                    onSelect={() => {}}
                    onOpen={(rect) => onOpenMovie(movie, rect)}
                    onQuickPlay={() => onQuickPlay(movie)}
                  />
                ))}
              </div>
            </div>
          ) : (
            data.folders.length === 0 && (
              <div className="empty-state">
                <Film size={32} color="var(--text-muted)" />
                <h3>该目录下暂无影片记录</h3>
              </div>
            )
          )}
        </>
      )}
    </div>
  );
}
