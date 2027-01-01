import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Check, Edit3, ImagePlus, Link2, Lock, Save, Upload, X } from 'lucide-react';
import { api, mediaUrl } from '../api/client';
import type { MovieSummary } from '../types';
import { PosterImage } from './PosterImage';
import { Switch } from './Switch';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface MovieEditModalProps {
  movie: MovieSummary;
  onClose: () => void;
  onSaved: (updated: MovieSummary) => void;
  onNotify: (msg: string) => void;
}

export function MovieEditModal({ movie, onClose, onSaved, onNotify }: MovieEditModalProps) {
  const [code, setCode] = useState(movie.code);
  const [title, setTitle] = useState(movie.title);
  const [releaseDate, setReleaseDate] = useState(movie.releaseDate || '');
  const [durationMin, setDurationMin] = useState(
    movie.durationSec ? String(Math.round(movie.durationSec / 60)) : '',
  );
  const [studio, setStudio] = useState(movie.studio || '');
  const [label, setLabel] = useState(movie.label || '');
  const [series, setSeries] = useState(movie.series || '');
  const [director, setDirector] = useState(movie.director || '');
  const [actorsText, setActorsText] = useState(movie.actors.map((a) => a.name).join(', '));
  const [plot, setPlot] = useState(movie.plot || '');
  const [is4k, setIs4k] = useState(movie.is4k);
  const [hasSubtitle, setHasSubtitle] = useState(movie.hasSubtitle);
  const [isLtx, setIsLtx] = useState(movie.isLtx);
  const [isUncensored, setIsUncensored] = useState(movie.isUncensored);
  const [isLeaked, setIsLeaked] = useState(movie.isLeaked);
  const [manualLocked, setManualLocked] = useState(movie.manualLocked ?? true);
  const [saving, setSaving] = useState(false);

  // Artwork replacement
  const [artworkKind, setArtworkKind] = useState<'both' | 'fanart' | 'poster'>('both');
  const [artworkUrl, setArtworkUrl] = useState('');
  const [uploadingArt, setUploadingArt] = useState(false);
  const [previewMovie, setPreviewMovie] = useState<MovieSummary>(movie);
  const [titleError, setTitleError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useDialogA11y(true, dialogRef, onClose);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setTitleError('请填写影片标题后再保存');
      titleInputRef.current?.focus();
      return;
    }
    setTitleError('');
    setSaving(true);
    try {
      const cleanDate = releaseDate.trim() || null;
      const parsedYear = cleanDate ? Number.parseInt(cleanDate.slice(0, 4), 10) : null;
      const year = parsedYear && parsedYear >= 1980 && parsedYear <= 2099 ? parsedYear : null;
      const parsedMin = Number.parseInt(durationMin.trim(), 10);
      const durationSec = Number.isFinite(parsedMin) && parsedMin > 0 ? parsedMin * 60 : null;
      const actors = actorsText
        .split(/[、，,\n;；]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const updated = await api.updateMovie(movie.id, {
        code: code.trim() || movie.code,
        title: title.trim(),
        releaseDate: cleanDate,
        year,
        durationSec,
        studio: studio.trim() || null,
        label: label.trim() || null,
        series: series.trim() || null,
        director: director.trim() || null,
        plot: plot.trim() || null,
        actors,
        is4k,
        hasSubtitle,
        isLtx,
        isUncensored,
        isLeaked,
        manualLocked,
        scrapeStatus: movie.scrapeStatus === 'failed' || movie.scrapeStatus === 'pending' ? 'manual' : undefined,
      });
      onSaved(updated);
      onNotify('影片资料已保存（手工编辑受保护，不会被自动刮削覆盖）');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存影片资料失败');
    } finally {
      setSaving(false);
    }
  };

  const handleArtworkFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      onNotify('图片不能超过 10 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setUploadingArt(true);
      try {
        const res = await api.uploadMovieArtwork(movie.id, { kind: artworkKind, dataUrl });
        setPreviewMovie(res.movie);
        onSaved(res.movie);
        onNotify('自定义封面已上传并实时生效');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : '上传封面失败');
      } finally {
        setUploadingArt(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleArtworkUrl = async () => {
    const url = artworkUrl.trim();
    if (!url || uploadingArt) return;
    setUploadingArt(true);
    try {
      const res = await api.uploadMovieArtwork(movie.id, { kind: artworkKind, url });
      setPreviewMovie(res.movie);
      onSaved(res.movie);
      setArtworkUrl('');
      onNotify('已通过链接更换封面');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '下载图片失败');
    } finally {
      setUploadingArt(false);
    }
  };

  const coverSrc = mediaUrl(previewMovie.fanartPath || previewMovie.posterPath);

  return createPortal(
    <motion.div
      className="modal-backdrop"
      style={{ zIndex: 76 }}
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
        aria-labelledby="movie-edit-title"
        tabIndex={-1}
        className="movie-edit-modal"
        initial={{ opacity: 0, scale: 0.93, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 14 }}
        transition={{ type: 'spring', stiffness: 310, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="avatar-picker-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Edit3 size={17} color="var(--accent)" />
            <div>
              <h2 id="movie-edit-title" style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
                手动编辑影片资料 · <span className="mono">{movie.code}</span>
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                适合补齐冷门片 / FC2 资料或手动换封面，修改后默认受保护不被二次刮削覆盖
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="movie-edit-body">
          {/* Left Column: Custom Cover Replacement */}
          <div className="movie-edit-cover-col">
            <div className="movie-edit-cover-preview">
              {coverSrc ? (
                <PosterImage src={coverSrc} alt={previewMovie.title} framing="landscape" />
              ) : (
                <div className="poster-fallback">
                  <ImagePlus size={28} color="var(--text-muted)" />
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>暂无封面</div>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'both', label: '同时替换双封面' },
                  { id: 'fanart', label: '仅横版大图' },
                  { id: 'poster', label: '仅竖版海报' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`chip ${artworkKind === opt.id ? 'active' : ''}`}
                  onClick={() => setArtworkKind(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              style={{ display: 'none' }}
              onChange={handleArtworkFile}
            />
            <button
              type="button"
              className="btn btn-secondary"
              disabled={uploadingArt}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} color="var(--accent)" />
              {uploadingArt ? '上传中…' : '从本地上传新封面'}
            </button>

            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                aria-label="图片链接"
                value={artworkUrl}
                onChange={(e) => setArtworkUrl(e.target.value)}
                placeholder="或粘贴图片链接 http/https…"
                style={{ flex: 1, fontSize: 12, padding: '6px 9px' }}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!artworkUrl.trim() || uploadingArt}
                onClick={() => void handleArtworkUrl()}
              >
                <Link2 size={13} /> 应用
              </button>
            </div>

            <div className="movie-edit-flags-card">
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                版本属性角标
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12.5 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={is4k} onChange={(e) => setIs4k(e.target.checked)} />
                  4K 超清
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={hasSubtitle} onChange={(e) => setHasSubtitle(e.target.checked)} />
                  中文字幕
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={isLtx} onChange={(e) => setIsLtx(e.target.checked)} />
                  LTX
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={isUncensored} onChange={(e) => setIsUncensored(e.target.checked)} />
                  无码 / 破解
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={isLeaked} onChange={(e) => setIsLeaked(e.target.checked)} />
                  流出
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Lock size={13} color="var(--accent)" style={{ flexShrink: 0 }} />
              <Switch
                checked={manualLocked}
                onChange={setManualLocked}
                label="锁定手工资料（跳过自动批量刮削）"
              />
            </div>
          </div>

          {/* Right Column: Editable Metadata Form */}
          <div className="movie-edit-fields-col">
            <div className="movie-edit-grid-2">
              <label className="movie-edit-field">
                <span>番号</span>
                <input className="input mono" value={code} onChange={(e) => setCode(e.target.value)} />
              </label>
              <label className="movie-edit-field">
                <span>发行日期</span>
                <input
                  className="input mono"
                  value={releaseDate}
                  onChange={(e) => setReleaseDate(e.target.value)}
                  placeholder="YYYY-MM-DD，例如 2025-01-15"
                />
              </label>
            </div>

            <label className="movie-edit-field">
              <span>影片标题</span>
              <input
                ref={titleInputRef}
                className="input"
                value={title}
                aria-invalid={Boolean(titleError) || undefined}
                aria-describedby="movie-edit-title-err"
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (titleError && e.target.value.trim()) setTitleError('');
                }}
              />
              <span
                id="movie-edit-title-err"
                role={titleError ? 'alert' : undefined}
                style={{
                  minHeight: '1.25em',
                  fontSize: 12,
                  color: 'var(--accent-crimson)',
                  lineHeight: 1.35,
                }}
              >
                {titleError}
              </span>
            </label>

            <label className="movie-edit-field">
              <span>出演演员（多个用逗号隔开，自动匹配曾用名防重）</span>
              <input
                className="input"
                value={actorsText}
                onChange={(e) => setActorsText(e.target.value)}
                placeholder="例如：石川澪, 河北彩伽"
              />
            </label>

            <div className="movie-edit-grid-2">
              <label className="movie-edit-field">
                <span>片商</span>
                <input className="input" value={studio} onChange={(e) => setStudio(e.target.value)} />
              </label>
              <label className="movie-edit-field">
                <span>厂牌</span>
                <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
              </label>
              <label className="movie-edit-field">
                <span>系列</span>
                <input className="input" value={series} onChange={(e) => setSeries(e.target.value)} />
              </label>
              <label className="movie-edit-field">
                <span>导演 / 时长（分钟）</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    value={director}
                    onChange={(e) => setDirector(e.target.value)}
                    placeholder="导演"
                    style={{ flex: 1 }}
                  />
                  <input
                    className="input mono"
                    type="number"
                    min={0}
                    value={durationMin}
                    onChange={(e) => setDurationMin(e.target.value)}
                    placeholder="分钟"
                    style={{ width: 84 }}
                  />
                </div>
              </label>
            </div>

            <label className="movie-edit-field">
              <span>剧情简介</span>
              <textarea
                className="textarea"
                rows={4}
                value={plot}
                onChange={(e) => setPlot(e.target.value)}
                placeholder="手动补充剧情简介…"
                style={{ resize: 'vertical' }}
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 'auto', paddingTop: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="btn btn-primary" aria-disabled={saving || undefined} disabled={saving}>
                {saving ? <Check size={15} /> : <Save size={15} />}
                {saving ? '保存中…' : '保存修改'}
              </button>
            </div>
          </div>
        </form>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
