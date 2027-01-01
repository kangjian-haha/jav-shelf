import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  Camera,
  Check,
  ImagePlus,
  Link2,
  Loader2,
  RefreshCw,
  Sparkles,
  Upload,
  User,
  X,
} from 'lucide-react';
import { api, mediaUrl, previewImageUrl } from '../api/client';
import type { ActorAvatarCandidate, ActorRecord } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface ActorAvatarPickerModalProps {
  actor: ActorRecord;
  onClose: () => void;
  onApplied: (updated: ActorRecord) => void;
  onNotify: (msg: string) => void;
}

type SourceFilter = 'all' | 'gfriends' | 'javbus' | 'wikipedia';

export function ActorAvatarPickerModal({
  actor,
  onClose,
  onApplied,
  onNotify,
}: ActorAvatarPickerModalProps) {
  const [candidates, setCandidates] = useState<ActorAvatarCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [customUrl, setCustomUrl] = useState('');
  const [uploadingCustom, setUploadingCustom] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y(true, dialogRef, onClose);

  const loadCandidates = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await api.getActorAvatarCandidates(actor.id, refresh);
        setCandidates(res.candidates);
        setFailedIds({});
        if (refresh) {
          onNotify(`已刷新候选头像，共找到 ${res.candidates.length} 张`);
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : '获取候选头像失败');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [actor.id, onNotify],
  );

  useEffect(() => {
    void loadCandidates(false);
  }, [loadCandidates]);

  const counts = useMemo(() => {
    let gfriends = 0;
    let javbus = 0;
    let wikipedia = 0;
    for (const c of candidates) {
      if (c.source === 'gfriends') gfriends++;
      else if (c.source === 'javbus') javbus++;
      else if (c.source === 'wikipedia') wikipedia++;
    }
    return { all: candidates.length, gfriends, javbus, wikipedia };
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    if (sourceFilter === 'all') return candidates;
    return candidates.filter((c) => c.source === sourceFilter);
  }, [candidates, sourceFilter]);

  const handleApplyCandidate = async (candidate: ActorAvatarCandidate) => {
    if (applyingId || uploadingCustom) return;
    setApplyingId(candidate.id);
    try {
      const res = await api.applyActorAvatar(actor.id, {
        url: candidate.url,
        source: candidate.source,
        referer: candidate.referer,
      });
      onApplied(res.actor);
      onNotify(`已切换头像（来源：${candidate.sourceLabel}）`);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '切换头像失败');
    } finally {
      setApplyingId(null);
    }
  };

  const handleApplyCustomUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = customUrl.trim();
    if (!url || uploadingCustom || applyingId) return;
    setUploadingCustom(true);
    try {
      const res = await api.applyActorAvatar(actor.id, { url });
      onApplied(res.actor);
      onNotify('已使用自定义链接更新演员头像');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '下载自定义头像失败');
    } finally {
      setUploadingCustom(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      onNotify('图片体积不能超过 8 MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setUploadingCustom(true);
      try {
        const res = await api.applyActorAvatar(actor.id, { dataUrl });
        onApplied(res.actor);
        onNotify(`已上传本地图片设为「${actor.name}」的头像`);
        onClose();
      } catch (err) {
        onNotify(err instanceof Error ? err.message : '上传本地头像失败');
      } finally {
        setUploadingCustom(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const currentAvatarUrl = mediaUrl(actor.avatarPath);

  return createPortal(
    <motion.div
      className="modal-backdrop"
      style={{ zIndex: 75 }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-picker-title"
        tabIndex={-1}
        className="avatar-picker-modal"
        initial={{ opacity: 0, scale: 0.92, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 14 }}
        transition={{ type: 'spring', stiffness: 310, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="avatar-picker-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div className="avatar-picker-current">
              {currentAvatarUrl ? (
                <img src={currentAvatarUrl} alt={actor.name} />
              ) : (
                <User size={20} color="var(--text-muted)" />
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <h2 id="avatar-picker-title" style={{ margin: 0, fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>更换「{actor.name}」的头像</span>
                {!loading && (
                  <span className="badge badge-part" style={{ fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
                    共 {candidates.length} 张候选
                  </span>
                )}
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                汇聚 Gfriends 各片商/修复池图库、JavBus 与 Wikipedia 候选照片，每张均标注来源，点击即可切换
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading || refreshing}
              onClick={() => void loadCandidates(true)}
            >
              <RefreshCw size={13} className={refreshing ? 'spin' : ''} />
              {refreshing ? '刷新中…' : '刷新索引'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="关闭">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Source Filter Chips */}
        <div className="avatar-picker-toolbar">
          <div className="chip-row" role="group" aria-label="候选头像来源筛选">
            <button
              type="button"
              aria-pressed={sourceFilter === 'all'}
              className={`chip ${sourceFilter === 'all' ? 'active' : ''}`}
              onClick={() => setSourceFilter('all')}
            >
              全部来源 ({counts.all})
            </button>
            {counts.gfriends > 0 && (
              <button
                type="button"
                aria-pressed={sourceFilter === 'gfriends'}
                className={`chip ${sourceFilter === 'gfriends' ? 'active' : ''}`}
                onClick={() => setSourceFilter('gfriends')}
              >
                Gfriends ({counts.gfriends})
              </button>
            )}
            {counts.javbus > 0 && (
              <button
                type="button"
                aria-pressed={sourceFilter === 'javbus'}
                className={`chip ${sourceFilter === 'javbus' ? 'active' : ''}`}
                onClick={() => setSourceFilter('javbus')}
              >
                JavBus ({counts.javbus})
              </button>
            )}
            {counts.wikipedia > 0 && (
              <button
                type="button"
                aria-pressed={sourceFilter === 'wikipedia'}
                className={`chip ${sourceFilter === 'wikipedia' ? 'active' : ''}`}
                onClick={() => setSourceFilter('wikipedia')}
              >
                Wikipedia ({counts.wikipedia})
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={uploadingCustom || Boolean(applyingId)}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={13} />
              上传本地图片
            </button>
          </div>
        </div>

        {/* Candidate Grid */}
        <div className="avatar-picker-body">
          {loading ? (
            <div className="avatar-picker-empty">
              <Loader2 size={26} className="spin" color="var(--accent)" />
              <div style={{ marginTop: 10, fontSize: 13.5, color: 'var(--text-secondary)' }}>
                正在从 Gfriends 图库、JavBus 与 Wikipedia 搜索候选头像…
              </div>
            </div>
          ) : filteredCandidates.length === 0 ? (
            <div className="avatar-picker-empty">
              <ImagePlus size={32} color="var(--text-muted)" />
              <div style={{ marginTop: 10, fontSize: 14, fontWeight: 600 }}>暂未匹配到在线候选头像</div>
              <div style={{ marginTop: 4, fontSize: 12.5, color: 'var(--text-muted)' }}>
                你可以点击右上角「上传本地图片」或在下方粘贴自定义图片链接设为头像
              </div>
            </div>
          ) : (
            <div className="avatar-candidate-grid">
              {filteredCandidates.map((c) => {
                const isApplying = applyingId === c.id;
                const failed = Boolean(failedIds[c.id]);
                const imgSrc = previewImageUrl(c.url, c.source);

                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`avatar-candidate-card ${isApplying ? 'applying' : ''}`}
                    disabled={Boolean(applyingId) || uploadingCustom}
                    onClick={() => void handleApplyCandidate(c)}
                    title={`来源：${c.sourceLabel}\n明细：${c.sourceDetail}\n点击立即应用为当前头像`}
                  >
                    <div className="avatar-candidate-media">
                      {!failed ? (
                        <img
                          src={imgSrc}
                          alt={c.sourceLabel}
                          loading="lazy"
                          onError={() =>
                            setFailedIds((prev) => ({ ...prev, [c.id]: true }))
                          }
                        />
                      ) : (
                        <div className="avatar-candidate-broken">
                          <Camera size={22} color="var(--text-muted)" />
                          <span>预览加载失败</span>
                        </div>
                      )}

                      <div className="avatar-candidate-badges">
                        <span className={`avatar-source-tag source-${c.source}`}>
                          {c.source === 'gfriends'
                            ? 'Gfriends'
                            : c.source === 'javbus'
                              ? 'JavBus'
                              : 'Wikipedia'}
                        </span>
                        {c.isAiFix && (
                          <span className="avatar-source-tag source-aifix">
                            <Sparkles size={10} />
                            AI 修复
                          </span>
                        )}
                      </div>

                      <div className="avatar-candidate-overlay">
                        {isApplying ? (
                          <span className="avatar-apply-pill">
                            <Loader2 size={14} className="spin" />
                            正在应用…
                          </span>
                        ) : (
                          <span className="avatar-apply-pill">
                            <Check size={14} />
                            设为当前头像
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="avatar-candidate-meta">
                      <div className="avatar-candidate-source" title={c.sourceLabel}>
                        {c.sourceLabel}
                      </div>
                      <div className="avatar-candidate-detail mono" title={c.sourceDetail}>
                        {c.sourceDetail}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Custom Image URL Footer */}
        <form className="avatar-picker-footer" onSubmit={(e) => void handleApplyCustomUrl(e)}>
          <Link2 size={15} color="var(--text-muted)" style={{ flexShrink: 0 }} />
          <input
            className="input"
            value={customUrl}
            onChange={(e) => setCustomUrl(e.target.value)}
            aria-label="自定义头像图片链接"
            placeholder="或直接粘贴任意图片直链（http/https）作为自定义头像…"
            style={{ flex: 1, padding: '6px 10px', fontSize: 12.5 }}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={!customUrl.trim() || uploadingCustom || Boolean(applyingId)}
          >
            {uploadingCustom ? '应用中…' : '应用链接'}
          </button>
        </form>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
