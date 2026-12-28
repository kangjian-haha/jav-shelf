import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  GitMerge,
  Layers,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { api, formatBytes } from '../api/client';
import type { TaxonomyOverviewResponse } from '../types';
import { resolveBundledStudioLogo } from './studioAssets';

interface TaxonomyPanelProps {
  onFilterStudio: (studio: string) => void;
  onFilterSeries: (series: string) => void;
  onFilterTag: (tagId: string) => void;
  onChanged: () => void;
  onNotify: (msg: string) => void;
}

type TaxTab = 'studios' | 'series' | 'tags';

export function TaxonomyPanel({
  onFilterStudio,
  onFilterSeries,
  onFilterTag,
  onChanged,
  onNotify,
}: TaxonomyPanelProps) {
  const [activeTab, setActiveTab] = useState<TaxTab>('studios');
  const [data, setData] = useState<TaxonomyOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [mergeMode, setMergeMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [targetName, setTargetName] = useState('');
  const [merging, setMerging] = useState(false);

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
      const kind = activeTab === 'studios' ? 'studio' : activeTab === 'series' ? 'series' : 'tag';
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

  const q = search.trim().toLowerCase();

  const filteredStudios = useMemo(
    () => (data?.studios ?? []).filter((s) => !q || s.name.toLowerCase().includes(q)),
    [data?.studios, q],
  );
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
            按片商、系列、标签纵览影库分布，支持重命名或将重复项一键合并归一
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="search-box" style={{ width: 220 }}>
            <Search size={14} />
            <input
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索片商、系列或标签..."
            />
          </div>

          <button
            type="button"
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
      <div className="taxonomy-tabs">
        <button
          type="button"
          className={`taxonomy-tab ${activeTab === 'studios' ? 'active' : ''}`}
          onClick={() => switchTab('studios')}
        >
          <Building2 size={15} />
          <span>片商 Studio</span>
          <span className="nav-badge">{data?.studios.length ?? 0}</span>
        </button>
        <button
          type="button"
          className={`taxonomy-tab ${activeTab === 'series' ? 'active' : ''}`}
          onClick={() => switchTab('series')}
        >
          <Layers size={15} />
          <span>系列 Series</span>
          <span className="nav-badge">{data?.series.length ?? 0}</span>
        </button>
        <button
          type="button"
          className={`taxonomy-tab ${activeTab === 'tags' ? 'active' : ''}`}
          onClick={() => switchTab('tags')}
        >
          <Tag size={15} />
          <span>标签 Tags</span>
          <span className="nav-badge">{data?.tags.length ?? 0}</span>
        </button>
      </div>

      {/* Merge Toolbar */}
      {mergeMode && (
        <div className="panel-card" style={{ borderColor: 'var(--border-strong)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <GitMerge size={16} color="var(--accent)" />
          <span style={{ fontSize: 13 }}>
            已选 <strong style={{ color: 'var(--accent)' }}>{selectedKeys.length}</strong> 项，合并为目标名称：
          </span>
          <input
            className="input"
            value={targetName}
            onChange={(e) => setTargetName(e.target.value)}
            placeholder="输入保留的标准名称..."
            style={{ width: 220, padding: '6px 10px' }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={selectedKeys.length === 0 || !targetName.trim() || merging}
            onClick={() => void handleConfirmMerge()}
          >
            {merging ? '合并中...' : '确认合并'}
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
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>正在汇总分类数据...</div>
      ) : activeTab === 'studios' ? (
        filteredStudios.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 12 }}>
            <Building2 size={32} color="var(--text-muted)" />
            <h3>暂无匹配的片商</h3>
          </div>
        ) : (
          <div className="studio-masonry-wall">
            {filteredStudios.map((s) => {
              const selected = selectedKeys.includes(s.name);
              const bundled = resolveBundledStudioLogo(s.name);

              return (
                <button
                  key={s.name}
                  type="button"
                  className={`studio-flip-card ${mergeMode ? 'merge-mode' : ''} ${selected ? 'selected' : ''}`}
                  onClick={() => (mergeMode ? toggleKey(s.name, s.name) : onFilterStudio(s.name))}
                >
                  <div className="studio-flip-inner">
                    {/* Front Face: Pure Organic Brand Logo */}
                    <div
                      className={`studio-flip-face studio-flip-front ${
                        bundled ? `plate-${bundled.plate}` : 'plate-custom'
                      }`}
                    >
                      {mergeMode && (
                        <span className={`studio-flip-check actor-merge-check ${selected ? 'checked' : ''}`}>
                          {selected && <Check size={11} strokeWidth={3} />}
                        </span>
                      )}

                      {bundled ? (
                        <img
                          src={bundled.url}
                          alt={s.name}
                          loading="lazy"
                          className="studio-wall-logo-img"
                        />
                      ) : (
                        <div className="studio-wall-typographic">
                          <span className="studio-wall-typo-name">{s.name}</span>
                          <span className="studio-wall-typo-sub mono">{s.count} 部</span>
                        </div>
                      )}
                    </div>

                    {/* Back Face: Pure Black Minimalist Info Card */}
                    <div className="studio-flip-face studio-flip-back">
                      <div className="studio-back-name" title={s.name}>
                        {s.name}
                      </div>
                      <div className="studio-back-stats mono">
                        <span className="studio-back-count">
                          <strong>{s.count}</strong> 部影片
                        </span>
                        <span className="studio-back-dot">·</span>
                        <span className="studio-back-size">{formatBytes(s.totalSizeBytes)}</span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )
      ) : (
        <div className="taxonomy-grid">
          {activeTab === 'series' &&
            filteredSeries.map((s) => {
              const selected = selectedKeys.includes(s.name);
              return (
                <button
                  key={s.name}
                  type="button"
                  className={`taxonomy-card ${selected ? 'selected' : ''}`}
                  onClick={() => (mergeMode ? toggleKey(s.name, s.name) : onFilterSeries(s.name))}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    {mergeMode && (
                      <span className={`actor-merge-check ${selected ? 'checked' : ''}`}>
                        {selected && <Check size={11} strokeWidth={3} />}
                      </span>
                    )}
                    <span className="taxonomy-card-name" title={s.name}>
                      {s.name}
                    </span>
                  </div>
                  <div className="taxonomy-card-meta mono">
                    <span>{s.count} 部</span>
                    <span>{formatBytes(s.totalSizeBytes)}</span>
                  </div>
                </button>
              );
            })}

          {activeTab === 'tags' &&
            filteredTags.map((t) => {
              const selected = selectedKeys.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`taxonomy-card ${selected ? 'selected' : ''}`}
                  onClick={() => (mergeMode ? toggleKey(t.id, t.name) : onFilterTag(t.id))}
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
                  <div className="taxonomy-card-meta mono">
                    <span>{t.movieCount ?? 0} 部</span>
                  </div>
                </button>
              );
            })}
        </div>
      )}
    </div>
  );
}
