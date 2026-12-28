import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, Play, RefreshCw, Search, Sparkles, Square } from 'lucide-react';
import { api, formatDuration } from '../api/client';
import type { JavDbSessionStatus, LibraryStats, ScrapedMetadataPreview, ScrapeQueueStatus } from '../types';

interface ScrapeQueuePanelProps {
  stats: LibraryStats | null;
  onViewFailed: () => void;
  onChanged: () => void;
  onNotify: (msg: string) => void;
}

const SOURCE_LABELS: Record<string, string> = {
  javdb: 'JavDB',
  javbus: 'JavBus',
  auto: '自动优先级',
  custom: '自定义 API',
};

function previewImgSrc(url: string | null | undefined, source: string): string | null {
  if (!url) return null;
  return `/api/scraper/preview-image?url=${encodeURIComponent(url)}&source=${encodeURIComponent(source)}`;
}

export function ScrapeQueuePanel({ stats, onViewFailed, onChanged, onNotify }: ScrapeQueuePanelProps) {
  const [status, setStatus] = useState<ScrapeQueueStatus | null>(null);
  const [javdbStatus, setJavdbStatus] = useState<JavDbSessionStatus | null>(null);
  const [openingLogin, setOpeningLogin] = useState(false);

  // Standalone code scrape tester (JavDB / JavBus / Auto)
  const [testCode, setTestCode] = useState('');
  const [testProvider, setTestProvider] = useState<'javdb' | 'javbus' | 'auto'>('javdb');
  const [testingCode, setTestingCode] = useState(false);
  const [testResult, setTestResult] = useState<ScrapedMetadataPreview | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const isElectron = Boolean(window.javShelfDesktop?.isElectron && window.javShelfDesktop?.openJavDbLogin);

  useEffect(() => {
    if (!isElectron || !window.javShelfDesktop?.getJavDbSessionStatus) return;
    window.javShelfDesktop
      .getJavDbSessionStatus()
      .then(setJavdbStatus)
      .catch(() => {});
  }, [isElectron]);

  const handleOpenJavDbLogin = async () => {
    if (!window.javShelfDesktop?.openJavDbLogin) return;
    setOpeningLogin(true);
    try {
      const next = await window.javShelfDesktop.openJavDbLogin();
      setJavdbStatus(next);
      onNotify(
        next.hasSession
          ? 'JavDB 会话已保存，后续刮削将自动复用该会话'
          : '已关闭 JavDB 登录窗口（未检测到有效登录会话）',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '打开 JavDB 登录窗口失败');
    } finally {
      setOpeningLogin(false);
    }
  };

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const s = await api.getScraperStatus();
        if (alive) setStatus(s);
      } catch {
        // ignore
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const handleStart = async (includeFailed: boolean) => {
    const res = await api.startScrape(includeFailed);
    setStatus(res.status);
    onChanged();
    onNotify(res.queued > 0 ? `已将 ${res.queued} 部影片加入刮削队列` : '当前没有待刮削的影片');
  };

  const handleStop = async () => {
    const res = await api.stopScrape();
    setStatus(res.status);
    onNotify('已停止刮削队列');
  };

  const handleTestScrape = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = testCode.trim();
    if (!q) {
      setTestError('请输入要爬取的番号（如 FCZ-032、SSIS-001）或 JavDB 链接');
      return;
    }
    setTestingCode(true);
    setTestError(null);
    setTestResult(null);
    try {
      const res = await api.previewScrapeCode(q, testProvider);
      if (res.ok && res.metadata) {
        setTestResult(res.metadata);
        onNotify(`已从 ${SOURCE_LABELS[res.metadata.source] || res.metadata.source} 爬取到 ${res.metadata.code}`);
      } else {
        setTestError(res.error || '未匹配到该番号的在线资料');
      }
    } catch (err) {
      setTestError(err instanceof Error ? err.message : '爬取失败');
    } finally {
      setTestingCode(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>自动刮削中心</h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            按番号联网拉取高清封面、剧照、演员、厂牌与标签，全部缓存到软件独立目录
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {isElectron && (
            <button
              className="btn btn-secondary"
              disabled={openingLogin}
              onClick={() => void handleOpenJavDbLogin()}
              title="在桌面端独立窗口中手动登录 JavDB，刮削时将自动复用同一会话与代理"
            >
              <KeyRound size={14} color={javdbStatus?.hasSession ? 'var(--accent-emerald)' : 'var(--accent-amber)'} />
              {openingLogin
                ? '等待登录窗口关闭...'
                : javdbStatus?.hasSession
                  ? 'JavDB 已建会话'
                  : '登录 JavDB'}
            </button>
          )}
          <button className="btn btn-primary" onClick={() => void handleStart(false)}>
            <Play size={14} fill="currentColor" /> 刮削待处理影片
          </button>
          <button className="btn btn-secondary" onClick={() => void handleStart(true)}>
            <RefreshCw size={14} /> 重试全部失败项
          </button>
          {status?.running && (
            <button className="btn btn-danger" onClick={() => void handleStop()}>
              <Square size={14} /> 停止队列
            </button>
          )}
        </div>
      </div>

      <div className="stat-strip">
        <div className="stat-box">
          <div className="stat-num">{stats?.pendingScrape ?? 0}</div>
          <div className="stat-label">待刮削影片</div>
        </div>
        <div className="stat-box">
          <div className="stat-num" style={{ color: 'var(--accent-crimson)' }}>
            {stats?.failedScrape ?? 0}
          </div>
          <div className="stat-label">刮削失败 / 未匹配</div>
        </div>
        <div className="stat-box">
          <div className="stat-num" style={{ color: 'var(--accent-emerald)' }}>
            {status?.completedCount ?? 0}
          </div>
          <div className="stat-label">本次会话成功</div>
        </div>
        <div className="stat-box">
          <div className="stat-num">{status?.queuedCount ?? 0}</div>
          <div className="stat-label">队列剩余</div>
        </div>
      </div>

      {/* Direct JavDB / JavBus Scrape Tester */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Search size={16} color="var(--accent-amber)" />
            在线番号试爬（JavDB / JavBus）
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
            直接输入番号（如 FCZ-032、SSIS-001）或 JavDB 详情链接，实时测试抓取封面、演员、标签与剧照
          </div>
        </div>

        <form onSubmit={(e) => void handleTestScrape(e)} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            id="scrape-test-code-input"
            className="input mono"
            value={testCode}
            onChange={(e) => setTestCode(e.target.value)}
            placeholder="输入番号，如 FCZ-032 或 /v/GZQpGJ"
            style={{ width: 250 }}
          />
          <div style={{ display: 'flex', gap: 6 }}>
            {(['javdb', 'javbus', 'auto'] as const).map((src) => (
              <button
                key={src}
                type="button"
                className={`chip ${testProvider === src ? 'active' : ''}`}
                onClick={() => setTestProvider(src)}
              >
                {SOURCE_LABELS[src]}
              </button>
            ))}
          </div>
          <button id="scrape-test-submit-btn" type="submit" className="btn btn-primary" disabled={testingCode}>
            {testingCode ? <RefreshCw size={14} className="spin" /> : <Sparkles size={14} />}
            {testingCode ? '正在爬取...' : '立即试爬'}
          </button>
        </form>

        {testError && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--accent-crimson-soft)',
              color: 'var(--accent-crimson)',
              fontSize: 13,
            }}
          >
            <AlertCircle size={15} />
            <span>{testError}</span>
          </div>
        )}

        {testResult && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(200px, 280px) 1fr',
              gap: 18,
              padding: 16,
              borderRadius: 12,
              background: 'var(--bg-rail)',
              border: '1px solid var(--border-default)',
            }}
          >
            <div>
              {previewImgSrc(testResult.fanartUrl || testResult.posterUrl, testResult.source) ? (
                <img
                  src={previewImgSrc(testResult.fanartUrl || testResult.posterUrl, testResult.source)!}
                  alt={testResult.code}
                  style={{ width: '100%', borderRadius: 10, border: '1px solid var(--border-subtle)' }}
                />
              ) : (
                <div className="poster-fallback" style={{ aspectRatio: '16/10', borderRadius: 10 }}>
                  <div className="poster-fallback-code">{testResult.code}</div>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="mono" style={{ fontWeight: 700, color: 'var(--accent-amber)', fontSize: 15 }}>
                  {testResult.code}
                </span>
                <span className="badge badge-sub">来源：{SOURCE_LABELS[testResult.source] || testResult.source}</span>
                {testResult.releaseDate && <span className="badge badge-part">{testResult.releaseDate}</span>}
                {testResult.durationSec && <span className="badge badge-part">{formatDuration(testResult.durationSec)}</span>}
              </div>

              <div style={{ fontWeight: 600, fontSize: 16, lineHeight: 1.4 }}>{testResult.title}</div>
              {testResult.originalTitle && testResult.originalTitle !== testResult.title && (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>原标题：{testResult.originalTitle}</div>
              )}

              <div style={{ fontSize: 13, color: 'var(--text-secondary)', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                {testResult.studio && <span>片商：<strong style={{ color: 'var(--text-primary)' }}>{testResult.studio}</strong></span>}
                {testResult.label && <span>发行：<strong style={{ color: 'var(--text-primary)' }}>{testResult.label}</strong></span>}
                {testResult.series && <span>系列：<strong style={{ color: 'var(--text-primary)' }}>{testResult.series}</strong></span>}
                {testResult.director && <span>导演：<strong style={{ color: 'var(--text-primary)' }}>{testResult.director}</strong></span>}
              </div>

              {testResult.actors.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>演员：</span>
                  {testResult.actors.map((name) => (
                    <span key={name} className="tag-pill custom">{name}</span>
                  ))}
                </div>
              )}

              {testResult.tags.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {testResult.tags.map((tag) => (
                    <span key={tag} className="tag-pill">{tag}</span>
                  ))}
                </div>
              )}

              {testResult.extrafanartUrls.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                    预览剧照 ({testResult.extrafanartUrls.length} 张)
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 8 }}>
                    {testResult.extrafanartUrls.slice(0, 6).map((url) => {
                      const proxied = previewImgSrc(url, testResult.source);
                      return proxied ? (
                        <img
                          key={url}
                          src={proxied}
                          alt="剧照预览"
                          style={{ width: '100%', aspectRatio: '16/10', objectFit: 'cover', borderRadius: 6 }}
                        />
                      ) : null;
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {status?.running && (
        <div className="panel-card" style={{ borderColor: 'var(--border-strong)', background: 'var(--accent-amber-soft)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, color: 'var(--accent-amber)' }}>
            <Sparkles size={16} />
            正在刮削：<span className="mono">{status.currentCode}</span>
          </div>
        </div>
      )}

      {(stats?.failedScrape ?? 0) > 0 && (
        <div className="panel-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            有 <strong>{stats?.failedScrape}</strong> 部影片未匹配到在线信息（可能是网络需要代理，或文件名番号不规范，可在详情页手动改番号重试）。
          </div>
          <button className="btn btn-secondary btn-sm" onClick={onViewFailed}>
            查看全部失败影片
          </button>
        </div>
      )}

      <div className="panel-card">
        <div style={{ fontWeight: 600, marginBottom: 12 }}>最近刮削日志</div>
        {!status || status.recentLogs.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>暂无刮削记录</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {status.recentLogs.map((log, idx) => (
              <div
                key={`${log.timestamp}-${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-rail)',
                  fontSize: 13,
                }}
              >
                {log.status === 'ok' ? (
                  <CheckCircle2 size={15} color="var(--accent-emerald)" />
                ) : (
                  <AlertCircle size={15} color={log.status === 'fallback' ? 'var(--accent-amber)' : 'var(--accent-crimson)'} />
                )}
                <span className="mono" style={{ fontWeight: 600, minWidth: 110, color: 'var(--accent-amber)' }}>
                  {log.code}
                </span>
                <span style={{ color: 'var(--text-secondary)', flex: 1 }}>{log.message}</span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {new Date(log.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
