import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Box,
  Captions,
  Check,
  CheckCircle2,
  Puzzle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  Expand,
  ExternalLink,
  FileVideo,
  FolderOpen,
  HardDrive,
  Languages,
  Unplug,
  Heart,
  Play,
  Plus,
  RefreshCw,
  Star,
  Tag as TagIcon,
  Tv,
  User,
  X,
} from 'lucide-react';
import { api, formatBytes, formatDuration, isLocalDesktopClient, mediaUrl, openExternalUrl } from '../api/client';
import type { MovieFileRecord, MovieSummary, SubtitleTrack } from '../types';
import type { FileAction } from '../../../shared/plugins';
import { CustomSelect } from './CustomSelect';
import { DvdCase3DModal } from './DvdCase3DModal';
import { InlineVideoPlayer } from './InlineVideoPlayer';
import { MovieEditModal } from './MovieEditModal';
import { MovieSpecBadges } from './MovieSpecBadges';
import { PosterImage } from './PosterImage';
import { RescrapeModal } from './RescrapeModal';
import { SiteLogo, SourceBadge } from './SiteLogo';
import { useDialogA11y } from '../hooks/useDialogA11y';

export interface OriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface MovieDetailProps {
  movie: MovieSummary;
  fileActions: FileAction[];
  onTranslate?: () => void;
  onTranslateSubtitle?: (file: MovieFileRecord, track: SubtitleTrack) => Promise<void> | void;
  onOpenPlugin: (pluginId: string, file: MovieFileRecord) => void;
  originRect?: OriginRect | null;
  initialOpenWebPlayer?: boolean;
  onClose: () => void;
  onUpdated: (movie: MovieSummary, progressOnly?: boolean) => void;
  onFilterActor: (actor: { id: string; name: string; avatarPath: string | null }) => void;
  onFilterStudio?: (studioName: string) => void;
  onFilterTag: (tagId: string) => void;
  onNotify: (msg: string) => void;
}

export function MovieDetail({
  movie,
  fileActions,
  onTranslate,
  onTranslateSubtitle,
  onOpenPlugin,
  originRect,
  initialOpenWebPlayer = false,
  onClose,
  onUpdated,
  onFilterActor,
  onFilterStudio,
  onFilterTag,
  onNotify,
}: MovieDetailProps) {
  const [selectedFileId, setSelectedFileId] = useState<string>(movie.files[0]?.id ?? '');
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [translatingSubFile, setTranslatingSubFile] = useState<string | null>(null);
  const [showWebPlayer, setShowWebPlayer] = useState(initialOpenWebPlayer);
  const [newTag, setNewTag] = useState('');
  const [showRescrapeModal, setShowRescrapeModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [notes, setNotes] = useState(movie.notes || '');
  const [display, setDisplay] = useState(() => localStorage.getItem('shelf.translationDisplay') || 'zh');
  const [codeCopied, setCodeCopied] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [show3DCase, setShow3DCase] = useState(false);
  const [siteBaseUrls, setSiteBaseUrls] = useState<{ javbus: string; javdb: string }>({
    javbus: 'https://www.javbus.com',
    javdb: 'https://javdb.com',
  });
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 960px)').matches : false,
  );
  const touchStartXRef = useRef<number | null>(null);
  const lightboxRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const detailSplitRef = useRef<HTMLDivElement | null>(null);
  const detailRightRef = useRef<HTMLDivElement | null>(null);
  const wheelCooldownRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 960px)');
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useDialogA11y(
    true,
    dialogRef,
    onClose,
    undefined,
    lightboxIndex !== null || show3DCase || showRescrapeModal || showEditModal,
  );

  const modalOrigin = useMemo(() => {
    if (!originRect || typeof window === 'undefined') {
      return { x: 0, y: 28, scale: 0.9 };
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const targetW = Math.min(vw - 48, 1240);
    const originCenterX = originRect.left + originRect.width / 2;
    const originCenterY = originRect.top + originRect.height / 2;
    const x = originCenterX - vw / 2;
    const y = originCenterY - vh / 2;
    const scale = Math.max(0.24, Math.min(0.62, originRect.width / Math.max(targetW, 320)));
    return { x, y, scale };
  }, [originRect]);

  useEffect(() => {
    if (movie.scrapeUrl) return;
    const src = (movie.scrapeSource || '').toLowerCase();
    if (!src.includes('javbus') && !src.includes('javdb')) return;
    api
      .getSettings()
      .then((s) => {
        setSiteBaseUrls({
          javbus: (s.javbusBaseUrl?.trim() || 'https://www.javbus.com').replace(/\/+$/, ''),
          javdb: (s.javdbBaseUrl?.trim() || 'https://javdb.com').replace(/\/+$/, ''),
        });
      })
      .catch(() => {});
  }, [movie.scrapeUrl, movie.scrapeSource]);

  const sourcePageUrl = useMemo(() => {
    const saved = movie.scrapeUrl?.trim();
    if (saved && /^https?:\/\//i.test(saved)) return saved;
    const src = (movie.scrapeSource || '').toLowerCase();
    if (src.includes('javbus')) {
      return `${siteBaseUrls.javbus}/${encodeURIComponent(movie.code)}`;
    }
    if (src.includes('javdb')) {
      return `${siteBaseUrls.javdb}/search?q=${encodeURIComponent(movie.code)}&f=all`;
    }
    return null;
  }, [movie.scrapeUrl, movie.scrapeSource, movie.code, siteBaseUrls]);

  const isDesktop = isLocalDesktopClient();
  const activeFile = movie.files.find((f) => f.id === selectedFileId) ?? movie.files[0];
  const { driveName, driveOnline } = activeFile ?? movie;
  const sameDrive = movie.files.every((f) => f.driveId === activeFile.driveId);

  useEffect(() => {
    if (!activeFile || !driveOnline) {
      setSubtitles([]);
      return;
    }
    let cancelled = false;
    api
      .getFileSubtitles(activeFile.id)
      .then((res) => {
        if (!cancelled) setSubtitles(res.tracks ?? []);
      })
      .catch(() => {
        if (!cancelled) setSubtitles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeFile?.id, driveOnline]);

  const handleTranslateSubtitle = async (track: SubtitleTrack) => {
    if (!activeFile || !onTranslateSubtitle || translatingSubFile) return;
    setTranslatingSubFile(track.fileName);
    try {
      await onTranslateSubtitle(activeFile, track);
    } finally {
      setTranslatingSubFile(null);
    }
  };

  const coverUrl = mediaUrl(movie.posterPath || movie.fanartPath);
  const fanartUrl = mediaUrl(movie.fanartPath || movie.posterPath);
  const stillUrls = useMemo(
    () => movie.extrafanart.map((rel) => mediaUrl(rel)).filter((u): u is string => Boolean(u)),
    [movie.extrafanart],
  );
  const galleryItems = useMemo(() => {
    const items: { url: string; label: string }[] = [];
    const seen = new Set<string>();
    const add = (url: string | null, label: string) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      items.push({ url, label });
    };
    add(fanartUrl, '完整封面');
    add(coverUrl, '竖版海报');
    stillUrls.forEach((url, i) => add(url, `剧照 ${i + 1}`));
    return items;
  }, [fanartUrl, coverUrl, stillUrls]);

  const openLightboxUrl = useCallback(
    (url: string | null) => {
      if (!url) return;
      const idx = galleryItems.findIndex((item) => item.url === url);
      if (idx >= 0) setLightboxIndex(idx);
    },
    [galleryItems],
  );

  const showPrevStill = useCallback(() => {
    setLightboxIndex((idx) => {
      if (idx === null || galleryItems.length === 0) return idx;
      return (idx - 1 + galleryItems.length) % galleryItems.length;
    });
  }, [galleryItems.length]);

  const showNextStill = useCallback(() => {
    setLightboxIndex((idx) => {
      if (idx === null || galleryItems.length === 0) return idx;
      return (idx + 1) % galleryItems.length;
    });
  }, [galleryItems.length]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setLightboxIndex(null);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        showPrevStill();
      } else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        showNextStill();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, showPrevStill, showNextStill]);

  useEffect(() => {
    if (lightboxIndex === null || galleryItems.length <= 1) return;
    const el = lightboxRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      // Allow normal horizontal scrolling when hovering the bottom thumbnail strip
      if ((e.target as HTMLElement | null)?.closest('.lightbox-thumbs')) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(delta) < 4) return;
      e.preventDefault();

      const now = Date.now();
      if (now < wheelCooldownRef.current) return;
      wheelCooldownRef.current = now + 150;

      if (delta > 0) showNextStill();
      else showPrevStill();
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [lightboxIndex, galleryItems.length, showNextStill, showPrevStill]);

  const absoluteStreamUrl = useMemo(() => {
    if (!activeFile || typeof window === 'undefined') return '';
    return `${window.location.origin}/api/stream/${activeFile.id}`;
  }, [activeFile]);

  const handleDesktopPlay = async () => {
    if (!driveOnline) {
      onNotify(`请先接入移动硬盘：${driveName}`);
      return;
    }
    try {
      const res = await api.playMovie(movie.id, activeFile?.id);
      onUpdated(res.movie);
      onNotify('已调用外部播放器打开影片');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '启动播放器失败');
    }
  };

  const handleRevealFolder = async () => {
    try {
      await api.revealMovie(movie.id, activeFile?.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '打开目录失败');
    }
  };

  const handleOpenWebPlayer = async () => {
    if (!driveOnline) {
      onNotify(`请先接入移动硬盘：${driveName}`);
      return;
    }
    setShowWebPlayer(true);
    if (isMobileViewport) {
      detailSplitRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      detailRightRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
    try {
      const res = await api.playMovie(movie.id, activeFile?.id, true);
      onUpdated(res.movie);
    } catch {
      // ignore play count error
    }
  };

  const handleToggleFavorite = async () => {
    const updated = await api.updateMovie(movie.id, { isFavorite: !movie.isFavorite });
    onUpdated(updated);
  };

  const handleToggleWatched = async () => {
    const updated = await api.updateMovie(movie.id, { isWatched: !movie.isWatched });
    onUpdated(updated);
  };

  const handleRating = async (val: number) => {
    const next = movie.rating === val ? 0 : val;
    const updated = await api.updateMovie(movie.id, { rating: next });
    onUpdated(updated);
  };

  const handleAddTag = async () => {
    const name = newTag.trim();
    if (!name) return;
    try {
      const res = await api.addMovieTag(movie.id, name);
      onUpdated(res.movie);
      setNewTag('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '添加标签失败');
    }
  };

  const handleRemoveTag = async (tagId: string) => {
    try {
      const res = await api.removeMovieTag(movie.id, tagId);
      onUpdated(res.movie);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '移除标签失败');
    }
  };

  const handleSaveNotes = async () => {
    const updated = await api.updateMovie(movie.id, { notes });
    onUpdated(updated);
    onNotify('备注已保存');
  };

  const copyMovieCode = async () => {
    const text = movie.code;
    if (!text) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), 1600);
      onNotify(`已复制番号：${text}`);
    } else {
      onNotify(`复制失败，请手动复制：${text}`);
    }
  };

  const copyStreamUrl = async () => {
    if (!absoluteStreamUrl) return;
    try {
      await navigator.clipboard.writeText(absoluteStreamUrl);
      onNotify('已复制局域网直链，可粘贴到手机播放器播放');
    } catch {
      onNotify(absoluteStreamUrl);
    }
  };

  const customTags = movie.tags.filter((t) => t.kind === 'custom');
  const scrapedTags = movie.tags.filter((t) => t.kind === 'scraped');

  return (
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      onClick={onClose}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="movie-detail-title"
        tabIndex={-1}
        className="detail-modal detail-modal-split"
        initial={{
          x: modalOrigin.x,
          y: modalOrigin.y,
          scale: modalOrigin.scale,
          opacity: 0.25,
        }}
        animate={{
          x: 0,
          y: 0,
          scale: 1,
          opacity: 1,
        }}
        exit={{
          x: modalOrigin.x,
          y: modalOrigin.y,
          scale: Math.max(0.2, modalOrigin.scale * 0.92),
          opacity: 0,
        }}
        transition={{
          type: 'spring',
          stiffness: 270,
          damping: 27,
          mass: 0.88,
        }}
        style={{ willChange: 'transform, opacity' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="detail-close" onClick={onClose} aria-label="关闭详情">
          <X size={18} />
        </button>

        <div className="detail-split" ref={detailSplitRef}>
          {isMobileViewport && showWebPlayer && activeFile && driveOnline && (
            <div className="detail-mobile-player-slot">
              <InlineVideoPlayer
                movie={movie}
                activeFile={activeFile}
                initialSubtitles={subtitles}
                absoluteStreamUrl={absoluteStreamUrl}
                onCopyStreamUrl={() => void copyStreamUrl()}
                onUpdated={onUpdated}
                onNotify={onNotify}
              />
            </div>
          )}

          <aside className="detail-left">
            {fanartUrl && (
              <div className="detail-left-bg" style={{ backgroundImage: `url(${fanartUrl})` }} />
            )}
            <div className="detail-left-content">
              {fanartUrl || coverUrl ? (
                <div className="detail-cover-wrap">
                  <button
                    type="button"
                    className="detail-cover-stage clickable"
                    title="点击预览高清大图与剧照画廊"
                    aria-label={`查看大图${galleryItems.length > 1 ? `（共 ${galleryItems.length} 张）` : ''}`}
                    onClick={() => openLightboxUrl(fanartUrl || coverUrl)}
                  >
                    <PosterImage
                      src={(fanartUrl || coverUrl)!}
                      alt={movie.title}
                      framing="landscape"
                    />
                    <span className="detail-cover-hint">
                      <Expand size={12} />
                      查看大图{galleryItems.length > 1 ? ` · ${galleryItems.length} 张` : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="detail-cover-3d-btn"
                    title="以 3D 实体 DVD 包装盒形式旋转预览封面、盒脊与封底"
                    onClick={() => setShow3DCase(true)}
                  >
                    <Box size={13} />
                    <span>3D 碟盒</span>
                  </button>
                </div>
              ) : (
                <div className="detail-cover-stage">
                  <div className="poster-fallback">
                    <div className="poster-fallback-code">{movie.code}</div>
                    <div className="poster-fallback-sub">暂无封面</div>
                  </div>
                </div>
              )}

              <section className="detail-files" aria-label="播放文件">
                <div className="detail-files-heading">
                  <strong>播放文件</strong>
                  {movie.files.length > 1 && <span className="mono">{movie.files.length}</span>}
                  {sameDrive && (
                    <span className="detail-file-drive" title={driveName}>
                      {driveOnline ? <HardDrive size={14} /> : <Unplug size={14} />}
                      <span>{driveName}</span>
                      <span className={driveOnline ? 'online' : 'offline'}>{driveOnline ? '在线' : '离线'}</span>
                    </span>
                  )}
                  {activeFile && fileActions.length > 0 && (
                    <CustomSelect
                      key={activeFile.id}
                      className="detail-file-plugin"
                      value=""
                      placeholder="插件"
                      icon={<Puzzle size={14} />}
                      disabled={!driveOnline}
                      menuMinWidth={280}
                      menuAlign="end"
                      menuHeader={
                        <div className="detail-plugin-input" title={`${driveName} · ${activeFile.relativePath}`}>
                          <span>当前文件 · {driveName}</span>
                          <strong><bdi>{activeFile.fileName}</bdi></strong>
                        </div>
                      }
                      options={fileActions.map(action => ({
                        value: action.pluginId, label: action.name, keywords: action.label,
                        tag: action.source === 'official' ? '官方' : '本地导入',
                      }))}
                      onChange={id => onOpenPlugin(id, activeFile)}
                    />
                  )}
                </div>
                <div className="detail-file-list">
                  {movie.files.map((file) => {
                    const folder = file.relativePath.slice(0, -file.fileName.length);
                    const resolution = file.height ? `${file.height}P` : movie.files.length === 1 ? movie.resolution : null;
                    return (
                      <label className="detail-file-row" key={file.id} title={file.relativePath}>
                        {movie.files.length > 1 ? (
                          <input
                            type="radio"
                            name="playback-file"
                            checked={file.id === activeFile.id}
                            onChange={() => setSelectedFileId(file.id)}
                          />
                        ) : (
                          <FileVideo size={16} />
                        )}
                        <span className="detail-file-info">
                          <span><bdi dir="ltr">{file.fileName}</bdi></span>
                          {(!sameDrive || folder) && (
                            <small>
                              {!sameDrive && (
                                <span className={file.driveOnline ? 'online' : 'offline'}>
                                  {file.driveName} · {file.driveOnline ? '在线' : '离线'}
                                </span>
                              )}
                              {folder}
                            </small>
                          )}
                        </span>
                        <span className="detail-file-size mono">
                          {resolution && <span>{resolution}</span>}
                          {formatBytes(file.sizeBytes)}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {subtitles.length > 0 && (
                  <div className="detail-subtitles" aria-label="外挂字幕">
                    <div className="detail-subtitles-heading">
                      <Captions size={13} />
                      <span>外挂字幕</span>
                      <span className="mono">{subtitles.length}</span>
                    </div>
                    <div className="detail-subtitle-list">
                      {subtitles.map((track) => {
                        const isSrt = track.ext.toLowerCase() === '.srt';
                        const badgeText = track.label && track.label !== track.fileName
                          ? track.label
                          : track.ext.replace(/^\./, '').toUpperCase();
                        return (
                          <div className="detail-subtitle-row" key={`${track.index}-${track.fileName}`} title={track.fileName}>
                            <span className="detail-subtitle-name">
                              <bdi dir="ltr">{track.fileName}</bdi>
                            </span>
                            <span className="detail-subtitle-badge">{badgeText}</span>
                            {onTranslateSubtitle && isSrt && (
                              <button
                                type="button"
                                className="detail-subtitle-translate"
                                disabled={!driveOnline || translatingSubFile !== null}
                                onClick={() => void handleTranslateSubtitle(track)}
                                title={`使用 AI 翻译「${track.fileName}」`}
                              >
                                <Languages size={12} />
                                <span>AI 翻译</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                {!driveOnline && <div className="offline">请接入「{driveName}」后播放。</div>}
              </section>

              <div className="detail-actions-stack">
                {isDesktop ? (
                  <>
                    <button
                      className="btn btn-primary detail-play-primary"
                      disabled={!driveOnline}
                      onClick={() => void handleDesktopPlay()}
                    >
                      <Play size={16} fill="currentColor" />
                      用 PotPlayer 播放
                    </button>
                    <div className="detail-actions-row">
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={!driveOnline}
                        onClick={() => void handleOpenWebPlayer()}
                      >
                        <Tv size={14} />
                        网页内预览
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={!driveOnline}
                        onClick={() => void handleRevealFolder()}
                      >
                        <FolderOpen size={14} />
                        打开文件位置
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      className="btn btn-primary detail-play-primary"
                      disabled={!driveOnline}
                      onClick={() => void handleOpenWebPlayer()}
                    >
                      <Play size={16} fill="currentColor" />
                      手机立即播放
                    </button>
                    <button className="btn btn-secondary btn-sm" onClick={() => void copyStreamUrl()}>
                      <Copy size={14} />
                      复制播放直链
                    </button>
                  </>
                )}
              </div>

              <div className="detail-quick-card">
                <div className="detail-ratings">
                  <div className="detail-my-rating">
                    我的评分
                    <div>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          type="button"
                          key={n}
                          onClick={() => void handleRating(n)}
                          title={`评 ${n} 星`}
                          aria-label={`评 ${n} 星`}
                          aria-pressed={movie.rating === n}
                        >
                          <Star
                            size={17}
                            color={n <= movie.rating ? 'var(--accent)' : 'currentColor'}
                            fill={n <= movie.rating ? 'var(--accent)' : 'none'}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  {movie.communityRating != null && movie.communityRating > 0 && (
                    <span className="detail-javdb-score-val mono">
                      <SiteLogo site="javdb" height={13} />
                      <Star size={13} fill="var(--accent)" color="var(--accent)" />
                      <strong>{movie.communityRating.toFixed(2)}</strong>
                      {movie.communityRatingCount != null && movie.communityRatingCount > 0 && (
                        <span className="detail-javdb-score-cnt">({movie.communityRatingCount} 人)</span>
                      )}
                    </span>
                  )}
                </div>
                <div className="detail-tools">
                  <button type="button" aria-pressed={movie.isFavorite} onClick={() => void handleToggleFavorite()}>
                    <Heart size={17} fill={movie.isFavorite ? 'currentColor' : 'none'} />
                    {movie.isFavorite ? '已收藏' : '收藏'}
                  </button>
                  <button type="button" className="detail-watched" aria-pressed={movie.isWatched} onClick={() => void handleToggleWatched()}>
                    <CheckCircle2 size={17} />
                    {movie.isWatched ? `已看 (${movie.playCount})` : '标记已看'}
                  </button>
                  <button type="button" title="编辑资料 / 封面" onClick={() => setShowEditModal(true)}>
                    <Edit3 size={17} />
                    编辑资料
                  </button>
                  <button type="button" onClick={() => setShowRescrapeModal(true)}>
                    <RefreshCw size={17} />
                    多源重刮
                  </button>
                </div>
              </div>
            </div>
          </aside>

          {/* RIGHT PANE: Scrollable Metadata, Actors, Tags, Notes, Stills */}
          <div className="detail-right" ref={detailRightRef}>
            <div className="detail-right-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingRight: 36 }}>
                <button
                  type="button"
                  className={`mono detail-code-pill clickable ${codeCopied ? 'copied' : ''}`}
                  onClick={() => void copyMovieCode()}
                  title="点击复制番号"
                >
                  <span>{movie.code}</span>
                  {codeCopied ? <Check size={13} /> : <Copy size={12} className="detail-code-copy-icon" />}
                </button>
                <MovieSpecBadges movie={movie} variant="inline" verbose />
                {onTranslate && (
                  <button className="btn btn-secondary btn-sm" onClick={onTranslate}>
                    <Languages size={14} /> {movie.titleZh || movie.plotZh ? '编辑译文' : '翻译资料'}
                  </button>
                )}
                {(movie.titleZh || movie.plotZh) && (
                  <CustomSelect value={display} onChange={setDisplay} options={[
                    { value: 'zh', label: '中文优先' }, { value: 'original', label: '显示原文' }, { value: 'both', label: '双语显示' },
                  ]} />
                )}
                {movie.scrapeSource &&
                  (sourcePageUrl ? (
                    <button
                      type="button"
                      className="detail-source-link"
                      onClick={() => openExternalUrl(sourcePageUrl)}
                      title={`打开来源网页：${sourcePageUrl}`}
                    >
                      <SourceBadge source={movie.scrapeSource} prefix="来源" height={13} className="" />
                      <ExternalLink size={11} className="detail-source-link-icon" />
                    </button>
                  ) : (
                    <SourceBadge
                      source={movie.scrapeSource}
                      prefix="来源"
                      height={13}
                      className="detail-source-pill"
                    />
                  ))}
              </div>
              <h1 id="movie-detail-title" style={{ margin: 0, fontSize: 20, lineHeight: 1.45, fontWeight: 700, paddingRight: 28 }}>
                {display === 'original' ? movie.title : movie.titleZh || movie.title}
              </h1>
              {display === 'both' && movie.titleZh && <div className="ai-note">{movie.title}</div>}
            </div>

            {/* Upgraded HTML5 Desktop/LAN Video Player (on mobile it pins to the top of detail-split) */}
            {!isMobileViewport && showWebPlayer && activeFile && driveOnline && (
              <InlineVideoPlayer
                movie={movie}
                activeFile={activeFile}
                initialSubtitles={subtitles}
                absoluteStreamUrl={absoluteStreamUrl}
                onCopyStreamUrl={() => void copyStreamUrl()}
                onUpdated={onUpdated}
                onNotify={onNotify}
              />
            )}

            {/* Scrape Failure Hint Banner */}
            {movie.scrapeStatus === 'failed' && movie.scrapeError && (
              <div
                className="panel-card"
                style={{
                  borderColor: 'var(--border-strong)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: '12px 16px',
                }}
              >
                <div style={{ fontSize: 12.5, color: 'var(--accent-crimson)' }}>
                  上次刮削提示：{movie.scrapeError}
                </div>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowRescrapeModal(true)}
                >
                  <RefreshCw size={13} />
                  打开多源刮削预览
                </button>
              </div>
            )}

            {/* Metadata Info Grid (3-column balanced grid) */}
            <div className="info-grid">
              <div>
                <div className="info-label">发行日期</div>
                <div className="info-value info-value-num">{movie.releaseDate || '--'}</div>
              </div>
              <div>
                <div className="info-label">时长</div>
                <div className="info-value info-value-num">{formatDuration(movie.durationSec)}</div>
              </div>
              <div>
                <div className="info-label">片商</div>
                {movie.studio && onFilterStudio ? (
                  <button
                    type="button"
                    className="info-value info-value-link"
                    title={`查看片商「${movie.studio}」详情`}
                    onClick={() => {
                      onFilterStudio(movie.studio!);
                      onClose();
                    }}
                  >
                    {movie.studio}
                  </button>
                ) : (
                  <div className="info-value">{movie.studio || '--'}</div>
                )}
              </div>
              <div>
                <div className="info-label">厂牌</div>
                <div className="info-value">{movie.label || '--'}</div>
              </div>
              <div>
                <div className="info-label">系列</div>
                <div className="info-value">{movie.series || '--'}</div>
              </div>
              <div>
                <div className="info-label">导演</div>
                <div className="info-value">{movie.director || '--'}</div>
              </div>
            </div>

            {/* Actors with Mini Avatars */}
            <div>
              <div className="detail-section-title">出演演员</div>
              {movie.actors.length > 0 ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {movie.actors.map((actor) => {
                    const av = mediaUrl(actor.avatarPath);
                    return (
                      <button
                        key={actor.id}
                        className="detail-actor-pill"
                        onClick={() => {
                          onFilterActor({ id: actor.id, name: actor.name, avatarPath: actor.avatarPath });
                          onClose();
                        }}
                      >
                        <span className="detail-actor-avatar">
                          {av ? (
                            <img src={av} alt={actor.name} />
                          ) : (
                            <User size={20} color="var(--text-muted)" />
                          )}
                        </span>
                        <span>{actor.name}</span>
                        {actor.gender === 'female' && (
                          <span className="actor-gender-tag female" title="女演员">♀</span>
                        )}
                        {actor.gender === 'male' && (
                          <span className="actor-gender-tag male" title="男演员">♂</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>暂无演员信息</div>
              )}
            </div>

            {/* Custom & Scraped Tags */}
            <div>
              <div className="detail-section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <TagIcon size={14} color="var(--accent)" />
                我的自定义标签
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
                {customTags.map((tag) => (
                  <span key={tag.id} className="tag-pill custom">
                    <button
                      type="button"
                      onClick={() => {
                        onFilterTag(tag.id);
                        onClose();
                      }}
                    >
                      {tag.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemoveTag(tag.id)}
                      title="移除标签"
                      aria-label={`移除标签：${tag.name}`}
                      style={{ opacity: 0.75 }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAddTag();
                  }}
                  style={{ display: 'inline-flex', gap: 6 }}
                >
                  <input
                    className="input"
                    aria-label="添加自定义标签"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="添加自定义标签…"
                    style={{ padding: '4px 10px', fontSize: 12, width: 150 }}
                  />
                  <button type="submit" className="btn btn-secondary btn-sm">
                    <Plus size={13} /> 添加
                  </button>
                </form>
              </div>

              {scrapedTags.length > 0 && (
                <>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>刮削类别标签</div>
                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                    {scrapedTags.map((tag) => (
                      <button
                        type="button"
                        key={tag.id}
                        className="tag-pill"
                        onClick={() => {
                          onFilterTag(tag.id);
                          onClose();
                        }}
                      >
                        {tag.name}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Preview Stills Gallery */}
            {stillUrls.length > 0 && (
              <div>
                <div className="detail-section-title">预览剧照 ({stillUrls.length})</div>
                <div className="stills-grid stills-grid-compact">
                  {stillUrls.map((src, idx) => (
                    <button
                      type="button"
                      key={src}
                      className="still-thumb-btn"
                      aria-label={`查看大图：剧照 ${idx + 1}`}
                      onClick={() => openLightboxUrl(src)}
                    >
                      <img src={src} alt={`剧照 ${idx + 1}`} loading="lazy" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Plot & Personal Notes */}
            {(movie.plot || (display !== 'original' && movie.plotZh)) && (
              <div>
                <div className="detail-section-title">简介</div>
                <p className="detail-plot">
                  {display === 'original' ? movie.plot : movie.plotZh || movie.plot}
                </p>
                {display === 'both' && movie.plotZh && <p className="ai-note detail-plot">{movie.plot}</p>}
              </div>
            )}

            <div>
              <div className="detail-section-title">个人备注</div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveNotes();
                }}
                style={{ display: 'flex', gap: 8 }}
              >
                <input
                  className="input"
                  aria-label="个人备注"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="写点观影感受或记录…"
                  style={{ flex: 1 }}
                />
                <button type="submit" className="btn btn-secondary">
                  保存备注
                </button>
              </form>
            </div>
          </div>
        </div>
      </motion.div>

      {showRescrapeModal && (
        <RescrapeModal
          movie={movie}
          onClose={() => setShowRescrapeModal(false)}
          onApplied={(updated) => onUpdated(updated)}
          onNotify={onNotify}
        />
      )}

      <AnimatePresence>
        {showEditModal && (
          <MovieEditModal
            movie={movie}
            onClose={() => setShowEditModal(false)}
            onSaved={(updated) => onUpdated(updated)}
            onNotify={onNotify}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {show3DCase && (fanartUrl || coverUrl) && (
          <DvdCase3DModal
            movie={movie}
            imageUrl={(fanartUrl || coverUrl)!}
            onClose={() => setShow3DCase(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {lightboxIndex !== null && galleryItems[lightboxIndex] && (
          <motion.div
            ref={lightboxRef}
            className="modal-backdrop lightbox-backdrop"
            style={{ zIndex: 80 }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => {
              e.stopPropagation();
              setLightboxIndex(null);
            }}
            onTouchStart={(e) => {
              touchStartXRef.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              const startX = touchStartXRef.current;
              const endX = e.changedTouches[0]?.clientX ?? null;
              touchStartXRef.current = null;
              if (startX === null || endX === null) return;
              const dx = endX - startX;
              if (Math.abs(dx) > 40) {
                if (dx < 0) showNextStill();
                else showPrevStill();
              }
            }}
          >
            <div className="lightbox-topbar" onClick={(e) => e.stopPropagation()}>
              <span className="lightbox-counter">
                {galleryItems[lightboxIndex].label} · {lightboxIndex + 1} / {galleryItems.length}
              </span>
              <span className="hide-mobile" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                点击图片 / 滚轮切换 · 支持 ← → 键
              </span>
              <button
                className="lightbox-close"
                aria-label="关闭大图预览"
                onClick={() => setLightboxIndex(null)}
              >
                <X size={20} />
              </button>
            </div>

            {galleryItems.length > 1 && (
              <button
                className="lightbox-nav lightbox-prev"
                aria-label="上一张"
                title="上一张 (←)"
                onClick={(e) => {
                  e.stopPropagation();
                  showPrevStill();
                }}
              >
                <ChevronLeft size={26} />
              </button>
            )}

            <motion.img
              key={galleryItems[lightboxIndex].url}
              src={galleryItems[lightboxIndex].url}
              alt={galleryItems[lightboxIndex].label}
              className="lightbox-img"
              title={galleryItems.length > 1 ? '点击查看下一张' : undefined}
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              onClick={(e) => {
                e.stopPropagation();
                if (galleryItems.length > 1) showNextStill();
              }}
            />

            {galleryItems.length > 1 && (
              <button
                className="lightbox-nav lightbox-next"
                aria-label="下一张"
                title="下一张 (→)"
                onClick={(e) => {
                  e.stopPropagation();
                  showNextStill();
                }}
              >
                <ChevronRight size={26} />
              </button>
            )}

            {galleryItems.length > 1 && (
              <div className="lightbox-thumbs" onClick={(e) => e.stopPropagation()}>
                {galleryItems.map((item, idx) => (
                  <button
                    key={item.url}
                    className={`lightbox-thumb-btn ${idx === lightboxIndex ? 'active' : ''}`}
                    onClick={() => setLightboxIndex(idx)}
                    aria-label={`查看 ${item.label}`}
                    title={item.label}
                  >
                    <img src={item.url} alt={item.label} />
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
