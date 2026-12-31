import { useEffect, useState } from 'react';
import {
  Archive, CheckCircle2, Clapperboard, Download, ExternalLink, FileVideo, FolderOpen,
  HardDrive, ListVideo, Plus, RefreshCw, Trash2, X,
} from 'lucide-react';
import type { PluginAction, PluginState, VideoJob, VideoOptions } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import type { MovieFileRecord } from '../types';
import { CustomSelect } from './CustomSelect';
import '../styles/plugins.css';

const bridge = window.javShelfDesktop?.plugins;
const statusLabels: Record<VideoJob['status'], string> = {
  queued: '等待中', running: '处理中', completed: '已完成', failed: '失败', cancelled: '已取消',
};

function message(error: unknown) {
  return String(error).replace(/^Error: Error invoking remote method '[^']+': Error: /, '');
}

interface PluginCenterProps {
  onConvert: () => void;
  onNotify: (msg: string) => void;
}

export function PluginCenterPanel({ onConvert, onNotify }: PluginCenterProps) {
  const [state, setState] = useState<PluginState>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!bridge) return;
    const unsubscribe = bridge.subscribe(setState);
    bridge.state().then(setState).catch((err) => setError(message(err)));
    return unsubscribe;
  }, []);

  if (!bridge) return (
    <div className="empty-state">
      <HardDrive size={32} color="var(--accent)" />
      <h2>请在桌面客户端管理插件</h2>
      <p>安装工具和转码由本机执行，局域网浏览器无法操作本地程序。</p>
    </div>
  );
  if (!state) return <div role="status">{error || '正在读取插件清单…'}</div>;

  const { catalog, installed, jobs, operation, updateAvailable } = state;
  const active = jobs.filter((job) => job.status === 'running' || job.status === 'queued').length;
  const locked = Boolean(operation || active);
  const run = async (action: PluginAction) => {
    setError('');
    try {
      const done = await bridge.run(action);
      if (!done) return;
      if (action.type === 'check') {
        const result = await bridge.state();
        onNotify(result.updateAvailable ? `可更新至 ${result.catalog.version}` : '插件清单已检查，暂无可用更新');
      }
      if (['install', 'import', 'link'].includes(action.type)) onNotify('已检测到 FFmpeg 和 FFprobe');
    } catch (err) {
      setError(message(err));
    }
  };

  return (
    <div className="plugins-page">
      <header className="plugin-row">
        <div>
          <h1>插件中心</h1>
          <p>按需安装桌面工具，管理本机的后台任务。</p>
        </div>
        <button className="btn btn-secondary btn-sm" disabled={locked} onClick={() => void run({ type: 'check' })}>
          <RefreshCw size={14} /> 检查更新
        </button>
      </header>

      <section className="panel-card plugin-package">
        <div className="plugin-row">
          <div className="plugin-id">
            <span className="plugin-logo"><Clapperboard size={26} /></span>
            <div>
              <div className="plugin-title">
                <h2>{catalog.name}</h2>
                <span className={`plugin-status ${installed?.enabled ? 'completed' : ''}`}>
                  {installed ? installed.enabled ? '已启用' : '已停用' : '未安装'}
                </span>
              </div>
              <p>{installed?.version || catalog.version} · {installed && !installed.managed ? '本机关联' : 'Windows x64'}
                {!installed && ` · ${formatBytes(catalog.size)}`}
              </p>
            </div>
          </div>
          {!operation && (installed ? (
            <div className="plugin-actions">
              {updateAvailable && (
                <button className="btn btn-primary" disabled={locked} onClick={() => void run({ type: 'install' })}>
                  <Download size={15} /> 更新至 {catalog.version}
                </button>
              )}
              <button className="btn btn-secondary" disabled={locked} onClick={() => void run({ type: 'enable', enabled: !installed.enabled })}>
                {installed.enabled ? '停用' : '启用'}
              </button>
              <button className="btn btn-ghost" disabled={locked} onClick={() => {
                const prompt = installed.managed ? '卸载插件中心安装的 FFmpeg 和 FFprobe？不会删除影片和转码结果。' : '解除与本机 FFmpeg 的关联？原程序将保留。';
                if (window.confirm(prompt)) void run({ type: 'uninstall' });
              }}>
                <Trash2 size={14} /> {installed.managed ? '卸载' : '解除关联'}
              </button>
            </div>
          ) : (
            <button className="btn btn-primary" onClick={() => void run({ type: 'install' })}>
              <Download size={16} /> 下载并安装
            </button>
          ))}
        </div>
        <p className="plugin-description">转换 MP4 / MKV，压缩视频，提取音频和内嵌字幕。启用后可从影片详情处理当前版本，也可以批量选择本地文件。</p>
        {operation && (
          <div className="plugin-operation" role="status">
            <div className="plugin-row">
              <span>{operation.label} {operation.progress !== null && `${operation.progress}%`}</span>
              {operation.progress !== null && (
                <button className="btn btn-ghost btn-sm" onClick={() => void run({ type: 'cancelInstall' })}>取消下载</button>
              )}
            </div>
            <progress max="100" value={operation.progress ?? undefined} />
          </div>
        )}
        {installed ? (
          <div className="plugin-path mono">{installed.ffmpegPath}</div>
        ) : (
          <div className="plugin-actions">
            <button className="btn btn-secondary btn-sm" disabled={locked} onClick={() => void run({ type: 'import' })}>
              <Archive size={14} /> 导入离线 ZIP
            </button>
            <button className="btn btn-secondary btn-sm" disabled={locked} onClick={() => void run({ type: 'link' })}>
              <FolderOpen size={14} /> 关联本机 FFmpeg
            </button>
          </div>
        )}
        <div className="plugin-row plugin-source">
          <span>更新源 · {state.localCatalog ? '本地插件仓库' : 'GitHub / jav-shelf-plugins'}</span>
          <button className="btn btn-ghost btn-sm" title={catalog.url}
            onClick={() => void window.javShelfDesktop!.openExternal!(catalog.url)}>
            FFmpeg-Builds · 下载指定 ZIP <ExternalLink size={12} />
          </button>
        </div>
      </section>
      {error && <div role="alert" className="plugin-error">{error}</div>}

      <section className="panel-card">
        <div className="plugin-row">
          <div className="plugin-title"><ListVideo size={19} /><h2>任务队列</h2>{active > 0 && <span>{active} 个进行中</span>}</div>
          <div className="plugin-actions">
            {jobs.length > active && (
              <button className="btn btn-ghost btn-sm" onClick={() => void run({ type: 'clear' })}>清除已结束记录</button>
            )}
            {installed?.enabled && (
              <button className="btn btn-primary btn-sm" disabled={Boolean(operation)} onClick={onConvert}>
                <Plus size={15} /> 添加任务
              </button>
            )}
          </div>
        </div>
        {jobs.length === 0 ? (
          <div className="plugin-empty">
            <FileVideo size={30} />
            <strong>暂无任务</strong>
            <span>{installed?.enabled ? '添加视频后将按顺序处理，切换页面不会中断。' : '启用 FFmpeg 后即可添加视频任务。'}</span>
          </div>
        ) : (
          <>
            <p>任务按顺序执行。完全退出软件会停止未完成任务并清空本次记录。</p>
            {jobs.map((job) => (
              <div className="plugin-job" key={job.id}>
                <div className="plugin-job-info">
                  <strong title={job.input}>{job.input.split(/[\\/]/).pop()}</strong>
                  <p title={job.output}>{job.output}</p>
                  {job.status === 'running' && <progress max="100" value={job.progress ?? undefined} />}
                  {job.error && <div className="plugin-error">{job.error}</div>}
                </div>
                <span className={`plugin-status ${job.status}`}>
                  {statusLabels[job.status]} {job.status === 'running' && job.progress !== null && `${job.progress}%`}
                </span>
                {job.status === 'completed' && (
                  <button className="btn btn-secondary btn-sm" onClick={() => void run({ type: 'reveal', id: job.id })}>打开位置</button>
                )}
                {(job.status === 'queued' || job.status === 'running') && (
                  <button className="btn btn-ghost btn-sm" onClick={() => void run({ type: 'cancel', id: job.id })}>取消</button>
                )}
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}

interface VideoToolsProps {
  file?: MovieFileRecord;
  onClose: () => void;
  onQueued: () => void;
}

export function VideoToolsDialog({ file, onClose, onQueued }: VideoToolsProps) {
  const [options, setOptions] = useState<VideoOptions>({
    mode: 'h264', container: 'mp4', height: 0, quality: 23, hardware: 'cpu',
  });
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState('');
  const encode = options.mode === 'h264' || options.mode === 'hevc';
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('.cselect-menu')) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [onClose]);

  const submit = async () => {
    setChoosing(true);
    setError('');
    try {
      const queued = await bridge!.run({ type: 'convert', options, fileId: file?.id });
      if (queued) onQueued();
    } catch (err) {
      setError(message(err));
    } finally {
      setChoosing(false);
    }
  };
  return (
    <div className="modal-backdrop plugin-backdrop" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="视频工具" className="video-options" onClick={(e) => e.stopPropagation()}>
        <div className="plugin-row">
          <div className="plugin-title"><Clapperboard size={21} color="var(--accent)" /><h2>视频工具</h2></div>
          <button className="btn btn-ghost btn-sm" aria-label="关闭视频工具" onClick={onClose}><X size={17} /></button>
        </div>
        <div className="plugin-path">
          {file ? `${file.driveName} · ${file.relativePath}` : '可以一次选择多个本地视频，按相同的设置处理。'}
        </div>
        <div className="video-fields">
          <div>处理方式
            <CustomSelect<VideoOptions['mode']> value={options.mode} onChange={(mode) => setOptions({ ...options, mode })}
              options={[
                { value: 'h264', label: 'H.264 转码' }, { value: 'hevc', label: 'H.265 转码' },
                { value: 'copy', label: '仅转封装' }, { value: 'audio', label: '提取音频 · M4A' },
                { value: 'subtitle', label: '提取字幕 · SRT' },
              ]} />
          </div>
          {(encode || options.mode === 'copy') && (
            <div>输出格式
              <CustomSelect<VideoOptions['container']> value={options.container}
                onChange={(container) => setOptions({ ...options, container })}
                options={[{ value: 'mp4', label: 'MP4' }, { value: 'mkv', label: 'MKV' }]} />
            </div>
          )}
          {encode && (
            <>
              <div>分辨率上限
                <CustomSelect value={String(options.height)}
                  onChange={(height) => setOptions({ ...options, height: Number(height) as VideoOptions['height'] })}
                  options={[{ value: '0', label: '原始分辨率' }, ...[1080, 720, 480].map((h) => ({ value: String(h), label: h + 'p' }))]} />
              </div>
              <div>画质
                <CustomSelect value={String(options.quality)}
                  onChange={(quality) => setOptions({ ...options, quality: Number(quality) as VideoOptions['quality'] })}
                  options={[{ value: '18', label: '高画质' }, { value: '23', label: '均衡' }, { value: '28', label: '小体积' }]} />
              </div>
              <div>编码器
                <CustomSelect<VideoOptions['hardware']> value={options.hardware} onChange={(hardware) => setOptions({ ...options, hardware })}
                  options={[
                    { value: 'cpu', label: 'CPU 软件编码' }, { value: 'nvenc', label: 'NVIDIA NVENC' },
                    { value: 'qsv', label: 'Intel QSV' }, { value: 'amf', label: 'AMD AMF' },
                  ]} />
              </div>
            </>
          )}
        </div>
        <p>{options.mode === 'subtitle' ? '提取第一条内嵌文字字幕，不支持图片字幕。'
          : options.mode === 'audio' ? '将第一条音轨导出为 AAC 音频。'
          : '保留第一条视频和音频轨道，不包含字幕。'}</p>
        {encode && options.hardware !== 'cpu' && <p>硬件编码需要对应显卡、驱动和 FFmpeg 编码器支持。</p>}
        <p className="video-safe"><CheckCircle2 size={15} /> 保留原文件，输出目录中已有同名文件会提示失败。</p>
        {(encode || options.mode === 'copy') && <p>输出到开启自动监听的片库目录，符合扫描条件的视频会自动入库。</p>}
        {error && <div role="alert" className="plugin-error">{error}</div>}
        <div className="plugin-actions">
          <button className="btn btn-secondary" onClick={onClose}>取消</button>
          <button className="btn btn-primary" disabled={choosing} onClick={() => void submit()}>
            <FolderOpen size={15} /> {file ? '选择输出目录并加入队列' : '选择视频和输出目录'}
          </button>
        </div>
      </div>
    </div>
  );
}
