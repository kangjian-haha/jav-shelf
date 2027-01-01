import { useState } from 'react';
import { Check, PlugZap } from 'lucide-react';
import type { AiInfo, ProviderId, ProviderInput, ServiceChoice } from '../../../shared/plugins';
import { CustomSelect } from './CustomSelect';
import { useConfirm } from './ConfirmDialog';
import '../styles/ai.css';

const bridge = window.javShelfDesktop?.plugins;
export const providers: Record<ProviderId, { name: string; url: string; free?: boolean; note?: string }> = {
  google: {
    name: 'Google 翻译（免费）',
    url: 'https://translate.googleapis.com',
    free: true,
    note: '无需 API Key，开箱即用。自动复用软件内配置的代理，适合日常快速翻译标题、简介与字幕。',
  },
  bing: {
    name: 'Bing 翻译（免费）',
    url: 'https://api-edge.cognitive.microsofttranslator.com',
    free: true,
    note: '无需 API Key，基于 Edge 免费翻译接口，国内网络通常可直连，原生支持批量对齐翻译。',
  },
  deepseek: { name: 'DeepSeek', url: 'https://api.deepseek.com' },
  compatible: { name: 'OpenAI 兼容服务', url: '' },
  ollama: { name: 'Ollama 本地服务', url: 'http://127.0.0.1:11434/v1' },
};

const FREE_MODEL_LABELS: Record<string, string> = {
  'gtx-free': 'Google 免费翻译',
  'edge-free': 'Bing / Edge 免费翻译',
};

export function isFreeProviderId(provider: ProviderId): boolean {
  return Boolean(providers[provider]?.free);
}

export function aiError(error: unknown) {
  return String(error).replace(/^Error: Error invoking remote method '[^']+': Error: /, '');
}

export function defaultService(ai: AiInfo) {
  const selected = ai.providers.find(p => p.provider === ai.preferred) ?? ai.providers[0];
  return selected && { provider: selected.provider, model: selected.model };
}

export function ServicePicker({ ai, value, onChange, disabled }: {
  ai: AiInfo; value?: ServiceChoice; onChange: (choice: ServiceChoice) => void; disabled?: boolean;
}) {
  const selected = ai.providers.find(p => p.provider === value?.provider);
  if (!selected || !value) return <p className="ai-note">请先在「设置 → AI 服务」添加翻译服务并选择默认模型。</p>;
  const isFree = isFreeProviderId(value.provider);
  return (
    <div className="ai-grid">
      <div>翻译服务
        <CustomSelect disabled={disabled} value={value.provider}
          options={ai.providers.map(p => ({
            value: p.provider,
            label: providers[p.provider].name,
            tag: providers[p.provider].free ? '免 Key' : undefined,
          }))}
          onChange={provider => onChange({ provider, model: ai.providers.find(p => p.provider === provider)!.model })} />
      </div>
      <div>{isFree ? '当前引擎' : '翻译模型'}
        <CustomSelect disabled={disabled || isFree} value={value.model}
          options={selected.models.map(model => ({ value: model, label: FREE_MODEL_LABELS[model] ?? model }))}
          onChange={model => onChange({ ...value, model })} />
      </div>
    </div>
  );
}

function ProviderEditor({ ai, provider }: { ai: AiInfo; provider: ProviderId }) {
  const confirm = useConfirm();
  const record = ai.providers.find(p => p.provider === provider);
  const isFree = isFreeProviderId(provider);
  const [url, setUrl] = useState(record?.url ?? providers[provider].url);
  const [key, setKey] = useState('');
  const [model, setModel] = useState(record?.model ?? '');
  const [models, setModels] = useState(record?.models ?? []);
  const [preferred, setPreferred] = useState(!ai.preferred || provider === ai.preferred);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function apply(action: 'test' | 'save' | 'delete') {
    const input: ProviderInput = { provider, url, model, key };
    setBusy(true);
    setStatus('');
    setError('');
    try {
      if (action === 'test') {
        const list = await bridge!.listModels(input);
        setModels(list);
        if (!list.includes(model)) setModel(list[0]);
        setStatus(isFree ? '连接成功 · 免费翻译接口可用' : `连接成功 · 已获取 ${list.length} 个模型`);
      } else if (action === 'save') {
        await bridge!.run({ type: 'saveProvider', input, models, preferred: isFree ? true : preferred });
        setKey('');
        setStatus(isFree ? `已将「${providers[provider].name}」设为默认翻译服务` : '已保存此服务');
      } else if (await confirm({
        title: `删除「${providers[provider].name}」配置？`,
        message: '将移除该服务配置及本机加密保存的 API Key，已保存的影片译文不会被删除。',
        confirmLabel: '删除服务',
        cancelLabel: '保留服务',
        tone: 'danger',
      })) {
        await bridge!.run({ type: 'deleteProvider', provider });
        setKey('');
        setModel('');
        setModels([]);
        setUrl(providers[provider].url);
        setStatus('已删除此服务');
      }
    } catch (err) {
      setError(aiError(err));
    } finally {
      setBusy(false);
    }
  }

  if (isFree) {
    const isDefault = ai.preferred === provider;
    return (
      <div className="ai-stack">
        <div className="plugin-row ai-hardware">
          <div>
            <strong>{providers[provider].name}</strong>
            <p className="ai-note">{providers[provider].note}</p>
          </div>
          {isDefault && <span className="ai-success"><Check size={14} /> 当前默认</span>}
        </div>
        <div className="plugin-row">
          <span className="ai-note">无需填写 API Key 或模型 ID，安装「AI 翻译」插件后立即可用。</span>
          <div className="plugin-actions">
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void apply('test')}>
              <PlugZap size={14} /> 测试连接
            </button>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || isDefault} onClick={() => void apply('save')}>
              {isDefault ? '已是默认服务' : '设为默认翻译服务'}
            </button>
          </div>
        </div>
        {status && <div role="status" className="ai-success">{status}</div>}
        {error && <div role="alert" className="plugin-error">{error}</div>}
      </div>
    );
  }

  return (
    <div className="ai-stack" onKeyDown={e => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
      <div className="ai-grid">
        <label>API 地址
          <input className="input" placeholder="https://…/v1" value={url} disabled={busy || provider === 'deepseek'}
            onChange={e => { setUrl(e.target.value); setKey(''); setModels([]); setModel(''); setStatus(''); }} />
        </label>
        <label>API Key
          <input className="input" type="password" autoComplete="new-password" disabled={busy}
            placeholder={record?.hasKey && url === record.url ? '已加密保存，留空保留' : '本机服务可留空'}
            value={key} onChange={e => { setKey(e.target.value); setStatus(''); }} />
        </label>
        <label>默认模型
          <input className="input" placeholder="填写模型 ID 或从右侧选择" disabled={busy} value={model}
            onChange={e => { setModel(e.target.value); setStatus(''); }} />
        </label>
        <div>模型列表
          <CustomSelect value={model} placeholder="先测试连接获取模型" disabled={busy || !models.length}
            options={models.map(id => ({ value: id, label: id }))} onChange={setModel} />
        </div>
      </div>
      <div className="plugin-row">
        <label className="ai-check"><input type="checkbox" checked={preferred} disabled={busy || !ai.preferred || ai.preferred === provider}
          onChange={e => setPreferred(e.target.checked)} /> 设为默认服务</label>
        <div className="plugin-actions">
          {record && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void apply('delete')}>删除服务</button>}
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !url} onClick={() => void apply('test')}>
            <PlugZap size={14} /> 测试连接并获取模型
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || !model.trim() || !url} onClick={() => void apply('save')}>保存 AI 服务</button>
        </div>
      </div>
      {status && <div role="status" className="ai-success">{status}</div>}
      {error && <div role="alert" className="plugin-error">{error}</div>}
      <p className="ai-note">密钥仅在本机加密保存。翻译时只发送所选文本，在线服务可能按用量计费。兼容服务需支持 Chat Completions 和 JSON 输出。</p>
    </div>
  );
}

export function AiSettings({ ai }: { ai: AiInfo }) {
  const [selected, setSelected] = useState<ProviderId>();
  const provider = selected ?? ai.preferred ?? 'google';

  return (
    <section className="panel-card ai-stack ai-settings">
      <div className="plugin-actions">
        {(Object.keys(providers) as ProviderId[]).map(id => (
          <button type="button" className="btn btn-secondary btn-sm" aria-pressed={provider === id} key={id} onClick={() => setSelected(id)}>
            {providers[id].name}{ai.providers.some(p => p.provider === id) && <Check size={13} />}
          </button>
        ))}
      </div>
      <ProviderEditor key={provider} ai={ai} provider={provider} />
    </section>
  );
}
