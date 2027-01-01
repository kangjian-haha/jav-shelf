import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Check,
  GitMerge,
  Image as ImageIcon,
  Layers,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, formatBytes, mediaUrl } from '../api/client';
import type { MovieSummary, SeriesOverviewItem, TaxonomyOverviewResponse } from '../types';
import { PosterImage } from './PosterImage';
import { useConfirm } from './ConfirmDialog';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface TaxonomyPanelProps {
  onFilterSeries: (series: string) => void;
  onFilterTag: (tagId: string) => void;
  onChanged: () => void;
  onNotify: (msg: string) => void;
}

type TaxTab = 'series' | 'tags';

export function TaxonomyPanel({
  onFilterSeries,
  onFilterTag,
  onChanged,
  onNotify,
}: TaxonomyPanelProps) {
  const confirm = useConfirm();
  const [activeTab, setActiveTab] = useState<TaxTab>('series');
  const [data, setData] = useState<TaxonomyOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [mergeMode, setMergeMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [targetName, setTargetName] = useState('');
  const [merging, setMerging] = useState(false);
  const [deletingTagId, setDeletingTagId] = useState<string | null>(null);

  // Series custom cover picker modal state
  const [coverModalSeries, setCoverModalSeries] = useState<SeriesOverviewItem | null>(null);
  const [seriesMovies, setSeriesMovies] = useState<MovieSummary[]>([]);
  const [loadingSeriesMovies, setLoadingSeriesMovies] = useState(false);
  const [savingSeriesCover, setSavingSeriesCover] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const coverDialogRef = useRef<HTMLDivElement | null>(null);

  const closeCoverModal = useCallback(() => setCoverModalSeries(null), []);
  useDialogA11y(Boolean(coverModalSeries), coverDialogRef, closeCoverModal);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getTaxonomy();
      setData(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '加载分类统计失败');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const switchTab = (next: TaxTab) => {
    setActiveTab(next);
    setSearch('');
    setMergeMode(false);
    setSelectedKeys([]);
    setTargetName('');
  };

  const toggleKey = (key: string, displayName: string) => {
    setSelectedKeys((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      if (!targetName && next.length === 1) {
        setTargetName(displayName);
      }
      return next;
    });
  };

  const handleConfirmMerge = async () => {
    const cleanTarget = targetName.trim();
    if (!cleanTarget || selectedKeys.length === 0 || merging) return;
    setMerging(true);
    try {
      const kind = activeTab === 'series' ? 'series' : 'tag';
      await api.mergeTaxonomy({
        kind,
        sources: selectedKeys,
        targetName: cleanTarget,
      });
      onNotify(`已将 ${selectedKeys.length} 项合并/重命名为「${cleanTarget}」`);
      setSelectedKeys([]);
      setTargetName('');
      setMergeMode(false);
      onChanged();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '合并失败');
    } finally {
      setMerging(false);
    }
  };

  const handleDeleteTag = async (tagId: string, tagName: string, movieCount = 0) => {
    if (deletingTagId) return;
    const ok = await confirm({
      title: `删除标签「${tagName}」？`,
      message:
        movieCount > 0
          ? `将从关联的 ${movieCount} 部影片中移除此标签，不会影响影片本身或原文件。`
          : '将永久删除该标签，不会影响任何影片或原文件。',
      confirmLabel: '删除标签',
      cancelLabel: '保留标签',
      tone: 'danger',
    });
    if (!ok) return;
    setDeletingTagId(tagId);
    try {
      await api.deleteTag(tagId);
      onNotify(`已删除标签「${tagName}」`);
      onChanged();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '删除标签失败');
    } finally {
      setDeletingTagId(null);
    }
  };

  const openSeriesCoverModal = async (seriesItem: SeriesOverviewItem) => {
    setCoverModalSeries(seriesItem);
    setSeriesMovies([]);
    setLoadingSeriesMovies(true);
    try {
      const res = await api.getMovies({
        series: seriesItem.name,
        sortBy: 'community_rating_desc',
        page: 1,
        pageSize: 60,
      });
      setSeriesMovies(res.items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '加载系列影片失败');
    } finally {
      setLoadingSeriesMovies(false);
    }
  };

  const handlePickSeriesMovieCover = async (coverPath: string | null) => {
    if (!coverModalSeries || savingSeriesCover) return;
    setSavingSeriesCover(true);
    try {
      await api.setSeriesCover({
        seriesName: coverModalSeries.name,
        coverPath,
      });
      onNotify(coverPath ? `已更新系列「${coverModalSeries.name}」的代表封面` : '已恢复自动挑选系列封面');
      setCoverModalSeries(null);
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '更新系列封面失败');
    } finally {
      setSavingSeriesCover(false);
    }
  };

  const handleUploadSeriesCoverFile = (file: File | null) => {
    if (!file || !coverModalSeries || savingSeriesCover) return;
    if (file.size > 10 * 1024 * 1024) {
      onNotify('图片不能超过 10MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setSavingSeriesCover(true);
      try {
        await api.setSeriesCover({
          seriesName: coverModalSeries.name,
          dataUrl,
        });
        onNotify(`已上传系列「${coverModalSeries.name}」的自定义封面`);
        setCoverModalSeries(null);
        await load();
      } catch (err) {
        onNotify(err instanceof Error ? err.message : '上传系列封面失败');
      } finally {
        setSavingSeriesCover(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const q = search.trim().toLowerCase();

  const filteredSeries = useMemo(
    () => (data?.series ?? []).filter((s) => !q || s.name.toLowerCase().includes(q)),
    [data?.series, q],
  );
  const filteredTags = useMemo(
    () => (data?.tags ?? []).filter((t) => !q || t.name.toLowerCase().includes(q)),
    [data?.tags, q],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>分类与标签管理</h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            按系列海报墙与标签纵览影库分布，支持重命名、自定义系列封面或一键合并重复项
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="search-box" style={{ width: 220 }}>
            <Search size={14} />
            <input
              type="search"
              className="input"
              aria-label="搜索系列或标签"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索系列或标签…"
            />
            {search && (
              <button
                type="button"
                className="search-clear-btn"
                aria-label="清空搜索"
                onClick={() => setSearch('')}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            aria-pressed={mergeMode}
            className={`btn btn-sm ${mergeMode ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => {
              setMergeMode((v) => !v);
              setSelectedKeys([]);
              setTargetName('');
            }}
          >
            <GitMerge size={14} />
            {mergeMode ? '退出合并模式' : '合并 / 重命名'}
          </button>
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="taxonomy-tabs" role="tablist" aria-label="分类视图">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'series'}
          className={`taxonomy-tab ${activeTab === 'series' ? 'active' : ''}`}
          onClick={() => switchTab('series')}
        >
          <Layers size={15} />
          <span>系列</span>
          <span className="nav-badge">{data?.series.length ?? 0}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tags'}
          className={`taxonomy-tab ${activeTab === 'tags' ? 'active' : ''}`}
          onClick={() => switchTab('tags')}
        >
          <Tag size={15} />
          <span>标签</span>
          <span className="nav-badge">{data?.tags.length ?? 0}</span>
        </button>
      </div>

      {/* Merge Toolbar */}
      {mergeMode && (
        <div className="panel-card" style={{ borderColor: 'var(--border-strong)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <GitMerge size={16} color="var(--accent)" />
          <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>
            已选 <strong style={{ color: 'var(--accent)' }}>{selectedKeys.length}</strong> 项，合并为目标名称：
          </span>
          <input
            className="input"
            aria-label="合并后的标准名称"
            value={targetName}
            onChange={(e) => setTargetName(e.target.value)}
            placeholder="输入保留的标准名称…"
            style={{ width: 220, padding: '6px 10px' }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={selectedKeys.length === 0 || !targetName.trim() || merging}
            onClick={() => void handleConfirmMerge()}
          >
            {merging ? '合并中…' : '确认合并'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setSelectedKeys([]);
              setTargetName('');
            }}
          >
            <X size={13} /> 清空选择
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>正在汇总分类数据…</div>
      ) : activeTab === 'series' ? (
        filteredSeries.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 12 }}>
            <Layers size={34} color="var(--text-muted)" />
            <h3>{q ? '暂无匹配的系列' : '影库中暂无系列信息'}</h3>
            <p>{q ? '试试更换搜索关键词。' : '刮削带系列信息的影片后，这里会自动生成系列海报墙。'}</p>
          </div>
        ) : (
          <div className="series-poster-grid">
            {filteredSeries.map((s) => {
              const selected = selectedKeys.includes(s.name);
              const leadCover = mediaUrl(s.covers[0]);
              const backCover1 = mediaUrl(s.covers[1]);
              const backCover2 = mediaUrl(s.covers[2]);
              const stackDepth = s.count >= 3 ? 2 : s.count === 2 ? 1 : 0;

              return (
                <div
                  key={s.name}
                  role="button"
                  tabIndex={0}
                  className={`series-poster-card ${selected ? 'selected' : ''} ${
                    stackDepth > 0 ? 'has-stack' : ''
                  }`}
                  onClick={() => (mergeMode ? toggleKey(s.name, s.name) : onFilterSeries(s.name))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (mergeMode) toggleKey(s.name, s.name);
                      else onFilterSeries(s.name);
                    }
                  }}
                >
                  {/* Layered Collection Stack Area */}
                  <div className="series-poster-stack">
                    {stackDepth >= 2 && (
                      <div
                        className="series-stack-layer layer-2"
                        style={backCover2 ? { backgroundImage: `url(${backCover2})` } : undefined}
                      />
                    )}
                    {stackDepth >= 1 && (
                      <div
                        className="series-stack-layer layer-1"
                        style={backCover1 ? { backgroundImage: `url(${backCover1})` } : undefined}
                      />
                    )}

                    <div className="series-poster-media">
                      {leadCover ? (
                        <PosterImage src={leadCover} alt={s.name} framing="landscape" loading="lazy" />
                      ) : (
                        <div className="series-poster-fallback">
                          <Layers size={28} color="var(--accent)" />
                          <span>{s.name}</span>
                        </div>
                      )}

                      {/* Top-left: Merge Checkbox or Cover Picker Button */}
                      {mergeMode ? (
                        <span className={`series-poster-check actor-merge-check ${selected ? 'checked' : ''}`}>
                          {selected && <Check size={11} strokeWidth={3} />}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="series-cover-edit-btn"
                          title="更换该系列的代表封面"
                          onClick={(e) => {
                            e.stopPropagation();
                            void openSeriesCoverModal(s);
                          }}
                        >
                          <Camera size={13} />
                          <span>换封面</span>
                        </button>
                      )}

                      {/* Top-right: Movie Count Pill */}
                      <span className="series-poster-count-badge mono">
                        <Layers size={11} />
                        {s.count} 部
                      </span>
                    </div>
                  </div>

                  {/* Card Footer */}
                  <div className="series-poster-body">
                    <div className="series-poster-title" title={s.name}>
                      {s.name}
                    </div>
                    <div className="series-poster-meta mono">
                      <span>{s.count} 部影片</span>
                      <span>·</span>
                      <span>{formatBytes(s.totalSizeBytes)}</span>
                      {s.hasCustomCover && <span className="series-custom-pin">已自定义封面</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="taxonomy-grid">
          {filteredTags.map((t) => {
            const selected = selectedKeys.includes(t.id);
            return (
              <div
                key={t.id}
                role="button"
                tabIndex={0}
                className={`taxonomy-card ${selected ? 'selected' : ''}`}
                onClick={() => (mergeMode ? toggleKey(t.id, t.name) : onFilterTag(t.id))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (mergeMode) toggleKey(t.id, t.name);
                    else onFilterTag(t.id);
                  }
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  {mergeMode && (
                    <span className={`actor-merge-check ${selected ? 'checked' : ''}`}>
                      {selected && <Check size={11} strokeWidth={3} />}
                    </span>
                  )}
                  <span className="taxonomy-card-name" title={t.name}>
                    {t.name}
                  </span>
                  {t.kind === 'custom' && <span className="cselect-option-tag">自定义</span>}
                </div>
                <div className="taxonomy-card-meta taxonomy-card-meta-row mono">
                  <span>{t.movieCount ?? 0} 部</span>
                  {!mergeMode && (
                      <button
                        type="button"
                        className="taxonomy-tag-del"
                        aria-label={`删除标签：${t.name}`}
                        title={`删除标签「${t.name}」`}
                        disabled={deletingTagId === t.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteTag(t.id, t.name, t.movieCount ?? 0);
                        }}
                      >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Series Cover Picker Modal */}
      {coverModalSeries &&
        createPortal(
          <div
            className="modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setCoverModalSeries(null);
            }}
          >
            <div
              ref={coverDialogRef}
              className="studio-norm-modal series-cover-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="series-cover-modal-title"
              tabIndex={-1}
            >
              <div className="studio-norm-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ImageIcon size={18} color="var(--accent)" />
                  <div>
                    <h2 id="series-cover-modal-title" style={{ margin: 0, fontSize: 17 }}>选择系列代表封面</h2>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      {coverModalSeries.name} · 从本系列影片封面中挑选，或上传自定义海报
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="关闭"
                  onClick={() => setCoverModalSeries(null)}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="studio-norm-body">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <input
                    ref={uploadInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      handleUploadSeriesCoverFile(file);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={savingSeriesCover}
                    onClick={() => uploadInputRef.current?.click()}
                  >
                    <Upload size={14} />
                    上传本地图片作为系列海报
                  </button>

                  {coverModalSeries.hasCustomCover && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={savingSeriesCover}
                      onClick={() => void handlePickSeriesMovieCover(null)}
                    >
                      <RotateCcw size={13} />
                      恢复自动挑选
                    </button>
                  )}
                </div>

                {loadingSeriesMovies ? (
                  <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)' }}>
                    正在加载系列内影片封面…
                  </div>
                ) : (
                  <div className="series-cover-picker-grid">
                    {seriesMovies
                      .filter((m) => Boolean(m.fanartPath || m.posterPath))
                      .map((m) => {
                        const rel = m.fanartPath || m.posterPath!;
                        const src = mediaUrl(rel)!;
                        const isCurrent = coverModalSeries.covers[0] === rel;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            className={`series-cover-option ${isCurrent ? 'active' : ''}`}
                            disabled={savingSeriesCover}
                            onClick={() => void handlePickSeriesMovieCover(rel)}
                          >
                            <div className="series-cover-option-img">
                              <PosterImage src={src} alt={m.code} framing="landscape" loading="lazy" />
                              {isCurrent && (
                                <span className="series-cover-current-tag">
                                  <Check size={11} strokeWidth={3} /> 当前封面
                                </span>
                              )}
                            </div>
                            <div className="series-cover-option-meta">
                              <span className="mono" style={{ color: 'var(--accent-amber)', fontWeight: 600 }}>
                                {m.code}
                              </span>
                              <span className="series-cover-option-title" title={m.title}>
                                {m.title}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>

              <div className="studio-norm-footer">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setCoverModalSeries(null)}
                >
                  关闭
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
