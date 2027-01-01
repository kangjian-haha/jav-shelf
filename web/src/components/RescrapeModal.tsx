import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { api, formatDuration } from '../api/client';
import type { MovieSummary, ScrapedMetadataPreview } from '../types';
import { SourceBadge, SourceLogoIcon } from './SiteLogo';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface RescrapeModalProps {
  movie: MovieSummary;
  onClose: () => void;
  onApplied: (updated: MovieSummary) => void;
  onNotify: (msg: string) => void;
}

const SOURCE_LABELS: Record<string, string> = {
  auto: '自动（按设置优先级）',
  javbus: 'JavBus',
  javdb: 'JavDB',
  custom: '自定义 API',
};

function previewImgSrc(
  url: string | null | undefined,
  source: string,
  fallback?: string | null,
): string | null {
  if (!url) return null;
  const params = new URLSearchParams({ url, source });
  if (fallback) params.set('fallback', fallback);
  return `/api/scraper/preview-image?${params.toString()}`;
}

export function RescrapeModal({ movie, onClose, onApplied, onNotify }: RescrapeModalProps) {
  const [code, setCode] = useState(movie.code);
  const [provider, setProvider] = useState<string>('auto');
  const [enabledSources, setEnabledSources] = useState<string[]>(['javbus', 'javdb', 'custom']);
  const [fetching, setFetching] = useState(false);
  const [applying, setApplying] = useState(false);
  const [preview, setPreview] = useState<ScrapedMetadataPreview | null>(null);
  const [error, setError] = useState<string | null>(movie.scrapeError || null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const safeClose = useCallback(() => {
    if (!applying) onClose();
  }, [applying, onClose]);

  useDialogA11y(true, dialogRef, safeClose);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        if (Array.isArray(s.scraperOrder) && s.scraperOrder.length > 0) {
          setEnabledSources(s.scraperOrder);
        }
      })
      .catch(() => {});
  }, []);

  const handlePreviewScrape = async () => {
    const trimmed = code.trim();
    if (!trimmed) {
      setError('请输入要刮削的番号');
      return;
    }
    setFetching(true);
    setError(null);
    try {
      const res = await api.previewScrapeMovie(movie.id, trimmed, provider);
      if (res.ok && res.metadata) {
        setPreview(res.metadata);
      } else {
        setPreview(null);
        setError(res.error || '未匹配到刮削结果，请尝试切换数据源或修正番号');
      }
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : '请求刮削预览失败');
    } finally {
      setFetching(false);
    }
  };

  const handleConfirmApply = async () => {
    if (!preview) return;
    setApplying(true);
    setError(null);
    try {
      const res = await api.applyScrapedMovie(movie.id, preview);
      if (res.ok && res.movie) {
        onApplied(res.movie);
        onNotify(`已应用来自 ${SOURCE_LABELS[preview.source] || preview.source} 的刮削资料`);
        onClose();
      } else {
        setError(res.error || '保存刮削结果失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '应用刮削结果失败');
    } finally {
      setApplying(false);
    }
  };

  const coverPreviewUrl = preview
    ? previewImgSrc(preview.fanartUrl || preview.posterUrl, preview.source)
    : null;

  return createPortal(
    <div
      className="modal-backdrop"
      style={{ zIndex: 75 }}
      onClick={(e) => {
        e.stopPropagation();
        if (!applying) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rescrape-modal-title"
        tabIndex={-1}
        className="rescrape-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rescrape-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Sparkles size={18} color="var(--accent-amber)" />
            <div>
              <h2 id="rescrape-modal-title" style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>
                修正番号与多源刮削预览
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                先预览刮削到的封面和资料，确认无误后再覆盖当前影片（自定义标签、评分、收藏与备注会保留）
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={applying}
            aria-label="关闭弹窗"
          >
            <X size={18} />
          </button>
        </div>

        <div className="rescrape-modal-body">
          {/* Code + Source Selector */}
          <div className="rescrape-controls">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                className="input mono"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handlePreviewScrape();
                  }
                }}
                placeholder="输入番号，例如 SSIS-001"
                style={{ width: 220 }}
              />

              <button
                type="button"
                className="btn btn-primary"
                disabled={fetching || applying}
                onClick={() => void handlePreviewScrape()}
              >
                {fetching ? <RefreshCw size={14} className="spin" /> : <Search size={14} />}
                {fetching ? '正在抓取预览…' : '开始刮削预览'}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', marginRight: 2 }}>选择数据源：</span>
              {(['auto', 'javbus', 'javdb', 'custom'] as const).map((id) => {
                const isEnabled = id === 'auto' || enabledSources.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`chip ${provider === id ? 'active' : ''}`}
                    onClick={() => setProvider(id)}
                    style={!isEnabled && provider !== id ? { opacity: 0.65 } : undefined}
                    title={
                      id === 'auto'
                        ? `按设置优先级依次尝试：${enabledSources.map((s) => SOURCE_LABELS[s] || s).join(' → ')}`
                        : isEnabled
                          ? `指定仅从 ${SOURCE_LABELS[id]} 刮削`
                          : `${SOURCE_LABELS[id]} 当前在设置中未默认启用，但此处仍可手动指定测试`
                    }
                  >
                    <SourceLogoIcon source={id} size={id === 'javdb' ? 15 : id === 'javbus' ? 14 : 13} />
                    {(id === 'auto' || id === 'custom') && <span>{SOURCE_LABELS[id]}</span>}
                    {id !== 'auto' && !isEnabled && <span style={{ fontSize: 11, opacity: 0.78 }}>(未启用)</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--accent-crimson-soft)',
                color: 'var(--accent-crimson)',
                fontSize: 13,
                lineHeight: 1.5,
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          {/* Preview Result Card */}
          {preview ? (
            <div className="rescrape-preview-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="badge badge-4k">预览结果（尚未保存）</span>
                  <SourceBadge
                    source={preview.source}
                    prefix="来源："
                    height={14}
                    className="badge badge-sub"
                  />
                  {preview.communityRating != null && preview.communityRating > 0 && (
                    <span className="badge badge-4k mono">
                      ★ {preview.communityRating.toFixed(2)}
                      {preview.communityRatingCount ? ` (${preview.communityRatingCount}人)` : ''}
                    </span>
                  )}
                  <span className="mono" style={{ fontWeight: 700, color: 'var(--accent-amber)', fontSize: 14 }}>
                    {preview.code}
                  </span>
                </div>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  可切换上方数据源再次预览对比
                </span>
              </div>

              <div className="rescrape-preview-grid">
                <div className="rescrape-preview-cover">
                  {coverPreviewUrl ? (
                    <img src={coverPreviewUrl} alt={preview.title} />
                  ) : (
                    <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                      该数据源未返回封面图
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.4 }}>{preview.title}</div>

                  <div className="rescrape-meta-list">
                    <div>
                      <span>发行日期：</span>
                      <strong>{preview.releaseDate || '--'}</strong>
                    </div>
                    <div>
                      <span>时长：</span>
                      <strong>{formatDuration(preview.durationSec)}</strong>
                    </div>
                    <div>
                      <span>片商：</span>
                      <strong>{preview.studio || '--'}</strong>
                    </div>
                    <div>
                      <span>厂牌 / 系列：</span>
                      <strong>{[preview.label, preview.series].filter(Boolean).join(' / ') || '--'}</strong>
                    </div>
                    <div>
                      <span>导演：</span>
                      <strong>{preview.director || '--'}</strong>
                    </div>
                    <div>
                      <span>预览剧照：</span>
                      <strong>{preview.extrafanartUrls.length} 张</strong>
                    </div>
                  </div>

                  {preview.actors.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>演员：</span>
                      {preview.actors.map((name) => {
                        const gender = preview.actorGenders?.[name];
                        return (
                          <span key={name} className="tag-pill custom" style={{ cursor: 'default' }}>
                            {name}
                            {gender === 'female' && <span className="actor-gender-tag female" title="女演员">♀</span>}
                            {gender === 'male' && <span className="actor-gender-tag male" title="男演员">♂</span>}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {preview.tags.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>标签：</span>
                      {preview.tags.slice(0, 14).map((t) => (
                        <span key={t} className="tag-pill" style={{ cursor: 'default' }}>
                          {t}
                        </span>
                      ))}
                      {preview.tags.length > 14 && (
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          +{preview.tags.length - 14}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {preview.plot && (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  <strong style={{ color: 'var(--text-primary)' }}>简介：</strong>
                  {preview.plot}
                </div>
              )}

              {preview.extrafanartUrls.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                    剧照预览（确认应用后将下载缓存到本地）
                  </div>
                  <div className="rescrape-stills-preview">
                    {preview.extrafanartUrls.slice(0, 6).map((url, idx) => (
                      <img
                        key={url}
                        src={previewImgSrc(url, preview.source, preview.extrafanartFallbacks?.[url]) || undefined}
                        alt={`剧照预览 ${idx + 1}`}
                        loading="lazy"
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rescrape-empty">
              <Sparkles size={26} color="var(--text-muted)" />
              <div>选择数据源并点击「开始刮削预览」，即可在这里先核对封面、演员与元数据</div>
            </div>
          )}
        </div>

        <div className="rescrape-modal-footer">
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            原文件名：<span className="mono">{movie.files[0]?.fileName || '--'}</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-ghost" disabled={applying} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!preview || applying || fetching}
              onClick={() => void handleConfirmApply()}
            >
              {applying ? <RefreshCw size={14} className="spin" /> : <Check size={14} />}
              {applying ? '正在下载封面并写入…' : '确认应用到影片'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
