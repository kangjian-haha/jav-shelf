import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Check, GitMerge, Loader2, Search, User, X } from 'lucide-react';
import { api, mediaUrl } from '../api/client';
import type { ActorRecord } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface ActorMergeModalProps {
  targetActor: ActorRecord;
  initialSelectedIds?: string[];
  onClose: () => void;
  onMerged: (target: ActorRecord, mergedCount: number) => void;
  onNotify: (msg: string) => void;
}

export function ActorMergeModal({
  targetActor,
  initialSelectedIds = [],
  onClose,
  onMerged,
  onNotify,
}: ActorMergeModalProps) {
  const [allActors, setAllActors] = useState<ActorRecord[]>([]);
  const [selectedCache, setSelectedCache] = useState<Record<string, ActorRecord>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [merging, setMerging] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const reqIdRef = useRef(0);

  useDialogA11y(true, dialogRef, onClose, searchInputRef);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 200);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    api
      .getActorPage(debouncedSearch, 'all', 1, 60, false)
      .then((res) => {
        if (reqId !== reqIdRef.current) return;
        const items = res.items.filter((a) => a.id !== targetActor.id);
        setAllActors(items);
        setSelectedCache((prev) => {
          const next = { ...prev };
          for (const a of items) {
            if (initialSelectedIds.includes(a.id) || next[a.id]) {
              next[a.id] = a;
            }
          }
          return next;
        });
      })
      .catch((err) => {
        if (reqId === reqIdRef.current) {
          onNotify(err instanceof Error ? err.message : '加载演员列表失败');
        }
      })
      .finally(() => {
        if (reqId === reqIdRef.current) setLoading(false);
      });
  }, [debouncedSearch, targetActor.id, initialSelectedIds, onNotify]);

  const filtered = allActors;

  const selectedActors = useMemo(
    () => selectedIds.map((id) => selectedCache[id] ?? allActors.find((a) => a.id === id)).filter((a): a is ActorRecord => Boolean(a)),
    [allActors, selectedCache, selectedIds],
  );

  const toggleSelect = (actor: ActorRecord) => {
    setSelectedCache((prev) => ({ ...prev, [actor.id]: actor }));
    setSelectedIds((prev) =>
      prev.includes(actor.id) ? prev.filter((item) => item !== actor.id) : [...prev, actor.id],
    );
  };

  const handleConfirmMerge = async () => {
    if (selectedIds.length === 0 || merging) return;
    setMerging(true);
    try {
      const res = await api.mergeActors(targetActor.id, selectedIds);
      onMerged(res.target, res.mergedCount);
      onNotify(
        `已将 ${res.mergedCount} 位重复演员合并至「${res.target.name}」，所有旧名已自动加入曾用名防重列表`,
      );
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '合并演员失败');
    } finally {
      setMerging(false);
    }
  };

  const previewNewAliases = useMemo(() => {
    const out: string[] = [];
    for (const s of selectedActors) {
      out.push(s.name, ...s.aliases);
    }
    return Array.from(new Set(out)).filter((n) => n !== targetActor.name);
  }, [selectedActors, targetActor.name]);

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
        aria-labelledby="actor-merge-title"
        tabIndex={-1}
        className="actor-merge-modal"
        initial={{ opacity: 0, scale: 0.92, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 14 }}
        transition={{ type: 'spring', stiffness: 310, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="avatar-picker-header">
          <div>
            <h2 id="actor-merge-title" style={{ margin: 0, fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <GitMerge size={17} color="var(--accent)" />
              <span>合并重复演员到「{targetActor.name}」</span>
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
              勾选同一位演员的曾用名或重复条目：名下全部作品将自动归并过来，旧名字会自动加入曾用名，以后刮削也不再重复创建
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="avatar-picker-toolbar">
          <div className="search-box" style={{ flex: 1, maxWidth: 'none' }}>
            <Search size={15} />
            <input
              ref={searchInputRef}
              type="search"
              className="input"
              aria-label="搜索要并入的重复演员"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索要并入的重复演员姓名或别名…"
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
          <span style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
            已选 <strong style={{ color: 'var(--accent)' }}>{selectedIds.length}</strong> 位
          </span>
        </div>

        <div className="actor-merge-list">
          {loading ? (
            <div className="avatar-picker-empty">
              <Loader2 size={24} className="spin" color="var(--accent)" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="avatar-picker-empty">
              <User size={28} color="var(--text-muted)" />
              <div style={{ marginTop: 8, fontSize: 13.5, color: 'var(--text-secondary)' }}>
                {allActors.length === 0 ? '片库中暂无其他演员可供合并' : '没有匹配的演员'}
              </div>
            </div>
          ) : (
            filtered.map((a) => {
              const checked = selectedIds.includes(a.id);
              const av = mediaUrl(a.avatarPath);
              return (
                <button
                  key={a.id}
                  type="button"
                  className={`actor-merge-row ${checked ? 'selected' : ''}`}
                  onClick={() => toggleSelect(a)}
                >
                  <span className={`actor-merge-check ${checked ? 'checked' : ''}`}>
                    {checked && <Check size={12} strokeWidth={3} />}
                  </span>
                  <div className="actor-merge-avatar">
                    {av ? (
                      <img src={av} alt={a.name} loading="lazy" />
                    ) : (
                      <User size={16} color="var(--text-muted)" />
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text-primary)' }}>
                      {a.name}
                    </div>
                    {a.aliases.length > 0 && (
                      <div
                        style={{
                          fontSize: 11.5,
                          color: 'var(--text-muted)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        别名：{a.aliases.join(' / ')}
                      </div>
                    )}
                  </div>
                  <span className="badge badge-part" style={{ flexShrink: 0 }}>
                    {a.movieCount} 部作品
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="actor-merge-footer">
          <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            {selectedActors.length > 0 ? (
              <span>
                合并后保留主名 <strong style={{ color: 'var(--accent)' }}>{targetActor.name}</strong>，
                自动收录别名：{previewNewAliases.slice(0, 5).join('、')}
                {previewNewAliases.length > 5 ? ` 等 ${previewNewAliases.length} 个` : ''}
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>请在上方选择要合并进来的重复演员</span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={selectedIds.length === 0 || merging}
              onClick={() => void handleConfirmMerge()}
            >
              {merging ? <Loader2 size={13} className="spin" /> : <GitMerge size={13} />}
              {merging ? '合并中…' : `确认合并 (${selectedIds.length})`}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
