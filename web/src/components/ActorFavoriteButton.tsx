import { useState } from 'react';
import { Heart } from 'lucide-react';
import { api } from '../api/client';
import type { ActorRecord } from '../types';

interface ActorFavoriteButtonProps {
  actor: ActorRecord;
  compact?: boolean;
  onUpdated: (actor: ActorRecord) => void;
  onNotify: (message: string) => void;
}

export function ActorFavoriteButton({ actor, compact, onUpdated, onNotify }: ActorFavoriteButtonProps) {
  const [saving, setSaving] = useState(false);
  const label = actor.isFavorite ? '取消收藏演员' : '收藏演员';

  const toggle = async () => {
    setSaving(true);
    try {
      const result = await api.updateActor(actor.id, { isFavorite: !actor.isFavorite });
      if (result.ok) onUpdated(result.actor);
      else onNotify(result.error);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存演员收藏失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <button
      type="button"
      className={compact ? 'actor-favorite-icon' : 'btn btn-secondary btn-sm actor-favorite-button'}
      title={label}
      aria-label={`${label}：${actor.name}`}
      aria-pressed={actor.isFavorite}
      disabled={saving}
      onClick={(event) => {
        event.stopPropagation();
        void toggle();
      }}
    >
      <Heart size={compact ? 17 : 15} fill={actor.isFavorite ? 'currentColor' : 'none'} />
      {!compact && (actor.isFavorite ? '已收藏' : '收藏演员')}
    </button>
  );
}
