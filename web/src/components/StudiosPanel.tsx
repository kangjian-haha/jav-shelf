import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Building2,
  Check,
  GitMerge,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatBytes } from '../api/client';
import type { StudioNormalizationPreview } from '../types';
import { resolveBundledStudioLogo } from './studioAssets';

interface StudioItem {
  name: string;
  count: number;
  totalSizeBytes: number;
}

interface StudiosPanelProps {
  onSelectStudio: (studioName: string) => void;
  onChanged: () => void;
  onNotify: (msg: string) => void;
}

export function StudiosPanel({
  onSelectStudio,
  onChanged,
  onNotify,
}: StudiosPanelProps) {
  const [studios, setStudios] = useState<StudioItem[]>([]);
  const [studioPreview, setStudioPreview] = useState<StudioNormalizationPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [mergeMode, setMergeMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [targetName, setTargetName] = useState('');
  const [merging, setMerging] = useState(false);
  const [normalizeModalOpen, setNormalizeModalOpen] = useState(false);
  const [selectedNormTargets, setSelectedNormTargets] = useState<string[]>([]);
  const [applyingNorm, setApplyingNorm] = useState(false);
  const [deletingAliasKey, setDeletingAliasKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [tax, preview] = await Promise.all([
        api.getTaxonomy(),
        api.getStudioNormalizePreview().catch(() => null),
      ]);
      setStudios(tax.studios);
      setStudioPreview(preview);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '加载片商列表失败');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!normalizeModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNormalizeModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [normalizeModalOpen]);

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      if (!targetName && next.length === 1) {
        setTargetName(key);
      }
      return next;
    });
  };

  const handleConfirmMerge = async () => {
    const cleanTarget = targetName.trim();
    if (!cleanTarget || selectedKeys.length === 0 || merging) return;
    setMerging(true);
    try {
      await api.mergeTaxonomy({
        kind: 'studio',
        sources: selectedKeys,
        targetName: cleanTarget,
      });
      onNotify(`已将 ${selectedKeys.length} 个片商合并/重命名为「${cleanTarget}」`);
      setSelectedKeys([]);
      setTargetName('');
      setMergeMode(false);
      onChanged();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '合并片商失败');
    } finally {
      setMerging(false);
    }
  };

  const openNormalizeModal = () => {
    setSelectedNormTargets((studioPreview?.groups ?? []).map((g) => g.targetName));
    setNormalizeModalOpen(true);
  };

  const toggleNormTarget = (name: string) => {
    setSelectedNormTargets((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name],
    );
  };

  const handleApplyNormalization = async () => {
    if (selectedNormTargets.length === 0 || applyingNorm) return;
    setApplyingNorm(true);
    try {
      const res = await api.applyStudioNormalization(selectedNormTargets);
      onNotify(`已规范合并 ${res.normalizedGroups} 组片商，更新 ${res.updatedMovies} 部影片`);
      setNormalizeModalOpen(false);
      onChanged();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '一键规范片商失败');
    } finally {
      setApplyingNorm(false);
    }
  };

  const handleDeleteAlias = async (aliasKey: string) => {
    if (deletingAliasKey) return;
    setDeletingAliasKey(aliasKey);
    try {
      await api.deleteStudioAlias(aliasKey);
      const nextPreview = await api.getStudioNormalizePreview().catch(() => null);
      setStudioPreview(nextPreview);
      onNotify('已删除该片商自定义别名规则');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '删除别名规则失败');
    } finally {
      setDeletingAliasKey(null);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredStudios = useMemo(
    () => studios.filter((s) => !q || s.name.toLowerCase().includes(q)),
    [studios, q],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>片商墙</h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            共收录 {studios.length} 家片商 · 点击任意厂牌进入厂商详情，按旗下演员筛选作品
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="search-box" style={{ width: 220 }}>
            <Search size={14} />
            <input
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索片商名称..."
            />
          </div>

          {studioPreview &&
            (studioPreview.totalGroupsCount > 0 || studioPreview.customAliases.length > 0) && (
              <button
                type="button"
                className={`btn btn-sm ${studioPreview.duplicateGroupsCount > 0 ? 'btn-primary' : 'btn-secondary'}`}
                onClick={openNormalizeModal}
              >
                <Sparkles size={14} />
                {studioPreview.totalGroupsCount > 0
                  ? studioPreview.duplicateGroupsCount > 0
                    ? `一键合并同名片商 (${studioPreview.totalGroupsCount})`
                    : `规范片商名称 (${studioPreview.totalGroupsCount})`
                  : `片商别名规则 (${studioPreview.customAliases.length})`}
              </button>
            )}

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

      {/* Manual Merge Toolbar */}
      {mergeMode && (
        <div
          className="panel-card"
          style={{ borderColor: 'var(--border-strong)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
        >
          <GitMerge size={16} color="var(--accent)" />
          <span style={{ fontSize: 13 }}>
            已选 <strong style={{ color: 'var(--accent)' }}>{selectedKeys.length}</strong> 家片商，合并为目标名称：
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
          <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 'auto' }}>
            合并后将自动记住别名映射，后续刮削自动归并
          </span>
        </div>
      )}

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>正在加载片商墙...</div>
      ) : filteredStudios.length === 0 ? (
        <div className="empty-state" style={{ marginTop: 12 }}>
          <Building2 size={34} color="var(--text-muted)" />
          <h3>{q ? '暂无匹配的片商' : '影库中暂无片商信息'}</h3>
          <p>{q ? '试试更换搜索关键词。' : '完成影片刮削或导入 NFO 后，片商会自动汇聚到这里。'}</p>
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
                onClick={() => (mergeMode ? toggleKey(s.name) : onSelectStudio(s.name))}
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
      )}

      {normalizeModalOpen &&
        studioPreview &&
        createPortal(
          <div
            className="modal-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setNormalizeModalOpen(false);
            }}
          >
            <div className="studio-norm-modal" role="dialog" aria-modal="true">
              <div className="studio-norm-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Sparkles size={18} color="var(--accent)" />
                  <div>
                    <h2 style={{ margin: 0, fontSize: 17 }}>片商同名去重与名称规范</h2>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      按主流英文品牌名自动合并日/英异名，未来刮削与剪藏也将自动归一化
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="关闭"
                  onClick={() => setNormalizeModalOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="studio-norm-body">
                {studioPreview.groups.length > 0 ? (
                  <>
                    <div className="studio-norm-summary">
                      <span>
                        检测到 <strong>{studioPreview.totalGroupsCount}</strong> 组可规范片商
                        {studioPreview.duplicateGroupsCount > 0 && (
                          <>
                            （含 <strong style={{ color: 'var(--accent)' }}>{studioPreview.duplicateGroupsCount}</strong> 组同名重复）
                          </>
                        )}
                        ，共将更新 <strong>{studioPreview.totalAffectedMovies}</strong> 部影片
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          if (selectedNormTargets.length === studioPreview.groups.length) {
                            setSelectedNormTargets([]);
                          } else {
                            setSelectedNormTargets(studioPreview.groups.map((g) => g.targetName));
                          }
                        }}
                      >
                        {selectedNormTargets.length === studioPreview.groups.length ? '取消全选' : '全选'}
                      </button>
                    </div>

                    <div className="studio-norm-list">
                      {studioPreview.groups.map((group) => {
                        const checked = selectedNormTargets.includes(group.targetName);
                        const logo = resolveBundledStudioLogo(group.targetName);
                        return (
                          <button
                            key={group.targetName}
                            type="button"
                            className={`studio-norm-item ${checked ? 'selected' : ''}`}
                            onClick={() => toggleNormTarget(group.targetName)}
                          >
                            <span className={`actor-merge-check ${checked ? 'checked' : ''}`}>
                              {checked && <Check size={11} strokeWidth={3} />}
                            </span>

                            <div className="studio-norm-item-main">
                              <div className="studio-norm-item-top">
                                <span
                                  className={`studio-norm-badge ${
                                    group.isDuplicateMerge ? 'is-dup' : 'is-canon'
                                  }`}
                                >
                                  {group.isDuplicateMerge ? '同名去重' : '名称规范'}
                                </span>
                                <span className="studio-norm-affected mono">
                                  更新 {group.affectedMovies} 部 · 合并后共 {group.totalMovies} 部
                                </span>
                              </div>

                              <div className="studio-norm-flow">
                                <div className="studio-norm-sources">
                                  {group.sources.map((src) => (
                                    <span
                                      key={src.name}
                                      className={`studio-norm-chip ${
                                        src.reason === 'already_canonical' ? 'is-existing' : ''
                                      }`}
                                    >
                                      <span>{src.name}</span>
                                      <span className="mono">{src.count}</span>
                                    </span>
                                  ))}
                                </div>

                                <ArrowRight size={14} className="studio-norm-arrow" />

                                <div className="studio-norm-target">
                                  {logo && (
                                    <span className={`studio-norm-mini-logo plate-${logo.plate}`}>
                                      <img src={logo.url} alt={group.targetName} />
                                    </span>
                                  )}
                                  <strong>{group.targetName}</strong>
                                </div>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="studio-norm-empty">
                    <Check size={20} color="var(--success, #22c55e)" />
                    <span>当前片商均已规范，没有检测到需要合并的重复项</span>
                  </div>
                )}

                {studioPreview.customAliases.length > 0 && (
                  <div className="studio-norm-aliases">
                    <div className="studio-norm-aliases-title">
                      已记住的自定义片商别名（{studioPreview.customAliases.length}）
                    </div>
                    <div className="studio-norm-alias-list">
                      {studioPreview.customAliases.map((a) => (
                        <div key={a.aliasKey} className="studio-norm-alias-row">
                          <span className="studio-norm-alias-raw">{a.aliasRaw}</span>
                          <ArrowRight size={12} color="var(--text-muted)" />
                          <strong className="studio-norm-alias-target">{a.canonicalName}</strong>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm studio-norm-alias-del"
                            title="删除该别名规则"
                            disabled={deletingAliasKey === a.aliasKey}
                            onClick={() => void handleDeleteAlias(a.aliasKey)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="studio-norm-footer">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setNormalizeModalOpen(false)}
                >
                  关闭
                </button>
                {studioPreview.groups.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={selectedNormTargets.length === 0 || applyingNorm}
                    onClick={() => void handleApplyNormalization()}
                  >
                    <Sparkles size={14} />
                    {applyingNorm
                      ? '正在规范...'
                      : `一键应用规范 (${selectedNormTargets.length})`}
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
