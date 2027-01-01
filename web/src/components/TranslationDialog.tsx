import { useCallback, useEffect, useRef, useState } from 'react';
import { Languages, X } from 'lucide-react';
import type { AiInfo, ServiceChoice, Translation } from '../../../shared/plugins';
import type { MovieSummary } from '../types';
import { api } from '../api/client';
import { aiError, defaultService, providers, ServicePicker } from './AiSettings';
import { useConfirm } from './ConfirmDialog';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface Props {
  ids: string[];
  onClose: () => void;
  onSaved: (count: number) => void;
}

export function TranslationDialog({ ids, onClose, onSaved }: Props) {
  const confirm = useConfirm();
  const bridge = window.javShelfDesktop!.plugins;
  const [ai, setAi] = useState<AiInfo>();
  const [choice, setChoice] = useState<ServiceChoice>();
  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Translation>>({});
  const [includePlot, setPlot] = useState(true);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const stop = useRef(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const batch = ids.length > 1;

  const safeClose = useCallback(() => {
    if (!status) onClose();
  }, [status, onClose]);

  useDialogA11y(true, dialogRef, safeClose);

  useEffect(() => {
    Promise.all([bridge.state(), Promise.all(ids.map(id => api.getMovie(id)))]).then(([state, found]) => {
      setAi(state.ai);
      setChoice(defaultService(state.ai!));
      setMovies(found);
      if (found.length === 1 && (found[0].titleZh || found[0].plotZh)) {
        const movie = found[0];
        setDrafts({ [movie.id]: { titleZh: movie.titleZh ?? '', plotZh: movie.plotZh ?? '' } });
      }
    }).catch(err => setError(aiError(err)));
  }, [bridge, ids]);

  const targets = movies.filter(movie => !batch || !(movie.titleZh || movie.plotZh));
  const count = Object.keys(drafts).length;

  async function preview() {
    if (!choice) return;
    const free = Boolean(providers[choice.provider]?.free);
    const ok = await confirm({
      title: free ? `使用 ${providers[choice.provider].name} 翻译？` : '发送至在线 AI 服务翻译？',
      message: free
        ? `将 ${targets.length} 部影片的标题${includePlot ? '及简介' : ''}发送至 ${providers[choice.provider].name}，不产生调用费用。`
        : `将 ${targets.length} 部影片的标题${includePlot ? '及简介' : ''}发送至 ${providers[choice.provider].name}（${choice.model}）翻译。在线接口可能产生调用费用。`,
      confirmLabel: '开始翻译',
      cancelLabel: '取消',
    });
    if (!ok) return;
    setError('');
    stop.current = false;
    try {
      for (const [i, movie] of targets.entries()) {
        if (stop.current) break;
        setStatus(`翻译中 ${i + 1} / ${targets.length}`);
        const draft = await bridge.translate(movie.id, choice, includePlot);
        setDrafts(prev => ({ ...prev, [movie.id]: draft }));
      }
    } catch (err) {
      setError(aiError(err));
    } finally {
      setStatus('');
    }
  }

  async function save() {
    setStatus('保存中');
    setError('');
    let saved = 0;
    try {
      for (const [movieId, translation] of Object.entries(drafts)) {
        await bridge.run({ type: 'saveTranslation', movieId, translation });
        saved++;
      }
      onSaved(saved);
    } catch (err) {
      setError(`已保存 ${saved} 部。${aiError(err)}`);
    } finally {
      setStatus('');
    }
  }

  return (
    <div className="modal-backdrop ai-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="翻译影片资料"
        tabIndex={-1}
        className="panel-card ai-dialog ai-stack"
      >
        <div className="plugin-row">
          <h2 className="plugin-title"><Languages size={20} /> 翻译影片资料</h2>
          <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(status)} onClick={onClose} aria-label="关闭翻译"><X size={17} /></button>
        </div>
        {ai && <ServicePicker ai={ai} value={choice} onChange={setChoice} disabled={Boolean(status)} />}
        <div className="plugin-row">
          <label className="ai-check"><input type="checkbox" checked={includePlot} disabled={Boolean(status)} onChange={e => setPlot(e.target.checked)} /> 同时翻译简介</label>
          {batch && <span className="ai-note">已选 {ids.length} 部 · 跳过已有译文 {movies.length - targets.length} 部</span>}
        </div>
        <div className="ai-previews">
          {targets.map(movie => {
            const draft = drafts[movie.id];
            return (
              <div key={movie.id} className="ai-stack">
                <strong>{movie.code} · {movie.title}</strong>
                {includePlot && movie.plot && <p className="ai-note">{movie.plot}</p>}
                {draft && <>
                  <label>中文标题<input className="input" value={draft.titleZh} disabled={Boolean(status)}
                    onChange={e => setDrafts({ ...drafts, [movie.id]: { ...draft, titleZh: e.target.value } })} /></label>
                  {(includePlot || draft.plotZh) && <label>中文简介<textarea className="textarea" rows={4} disabled={Boolean(status)} value={draft.plotZh}
                    onChange={e => setDrafts({ ...drafts, [movie.id]: { ...draft, plotZh: e.target.value } })} /></label>}
                </>}
              </div>
            );
          })}
        </div>
        {error && <div role="alert" className="plugin-error">{error}</div>}
        <div className="plugin-row">
          <span className="ai-note">{status || '译文可编辑，确认保存后生效。保留影片原文。'}</span>
          <div className="plugin-actions">
            {status.startsWith('翻译') && batch && <button className="btn btn-ghost" onClick={() => { stop.current = true; }}>本条结束后停止</button>}
            <button className="btn btn-secondary" disabled={!choice || !targets.length || Boolean(status)} onClick={() => void preview()}>
              {count ? '重新翻译' : '生成译文'}
            </button>
            <button className="btn btn-primary" disabled={!count || Boolean(status)} onClick={() => void save()}>
              {batch ? `保存 ${count} 部译文` : '保存译文'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
