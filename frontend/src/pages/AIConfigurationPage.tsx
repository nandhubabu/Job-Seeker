import { useEffect, useState } from 'react';
import { Bot, CheckCircle2, KeyRound, Play, Save } from 'lucide-react';
import { ErrorBanner, LoadingState, PageHeader } from '../components/Badges';
import { aiApi, extractErrorMessage } from '../services/api';
import type { ModelConfigDto } from '../types/api';

interface ProviderStatus {
  name: string;
  configured: boolean;
  maskedKey?: string;
  baseUrl?: string;
  note?: string;
}

interface ExecLog {
  id: string;
  task_name: string;
  provider: string;
  model_name: string;
  status: string;
  latency_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  estimated_cost_usd: number;
  used_fallback: boolean;
  error_message?: string;
  created_at: string;
}

const DEFAULT_MODEL_BY_PROVIDER: Record<string, string> = {
  gemini: 'gemini-2.0-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  ollama: 'llama3.2',
  heuristic: 'deterministic-v1',
};

export function AIConfigurationPage() {
  const [configs, setConfigs] = useState<ModelConfigDto[]>([]);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [logs, setLogs] = useState<ExecLog[]>([]);
  const [credProvider, setCredProvider] = useState('gemini');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState('');
  const [testModel, setTestModel] = useState('gemini-2.0-flash');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [m, p, l] = await Promise.all([aiApi.models(), aiApi.providersStatus(), aiApi.executionLogs()]);
      setConfigs(m);
      setProviders(p);
      setLogs(l);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveProviderCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await aiApi.saveProvider({
        provider: credProvider,
        api_key: apiKeyInput || undefined,
        base_url: baseUrlInput || undefined,
        is_enabled: true,
      });
      setApiKeyInput('');
      setMessage(`Saved encrypted credentials for '${credProvider}'.`);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTestProvider = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await aiApi.testProvider({ provider: credProvider, model_name: testModel });
      setMessage(`${credProvider} (${testModel}): ${res.message} (${res.latencyMs} ms)`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTask = async (cfg: ModelConfigDto) => {
    setError(null);
    setMessage(null);
    try {
      const updated = await aiApi.updateConfig(cfg);
      setConfigs(updated);
      setMessage(`Updated model routing for '${cfg.task_name}'.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleApplyProviderToAllTasks = async (targetProvider: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const defaultModel = DEFAULT_MODEL_BY_PROVIDER[targetProvider] || 'gpt-4o-mini';
      for (const cfg of configs) {
        if (cfg.task_name === 'embeddings' || cfg.task_name === 'reranker') continue;
        await aiApi.updateConfig({
          ...cfg,
          provider: targetProvider,
          model_name: defaultModel,
          is_enabled: true,
        });
      }
      setMessage(`Switched all LLM tasks to '${targetProvider}' (${defaultModel}) with automatic heuristic fallback.`);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading AI model router..." />;

  return (
    <div>
      <PageHeader
        title="Multi-Model AI Configuration"
        subtitle="Configure cloud LLM keys (encrypted at rest) or local Ollama, test connections, and route each specialist task."
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {providers.map((p) => (
          <div key={p.name} className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
            <div className="flex items-center justify-between font-semibold text-slate-900">
              <span className="uppercase">{p.name}</span>
              <span className={`rounded-full px-2 py-0.5 ${p.configured ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                {p.configured ? 'Ready' : 'No Key'}
              </span>
            </div>
            <div className="mt-1 text-slate-500">
              {p.note || (p.configured ? `Key: ${p.maskedKey}` : 'Add API key below to enable')}
            </div>
          </div>
        ))}
      </div>

      <form onSubmit={handleSaveProviderCreds} className="mb-6 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
          <KeyRound className="h-4 w-4 text-indigo-600" /> Connect & Test AI Provider
        </h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <select
            value={credProvider}
            onChange={(e) => {
              const p = e.target.value;
              setCredProvider(p);
              setTestModel(DEFAULT_MODEL_BY_PROVIDER[p] || '');
            }}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI / OpenAI-Compatible (Groq, OpenRouter)</option>
            <option value="anthropic">Anthropic Claude</option>
            <option value="ollama">Ollama (Local)</option>
          </select>

          <input
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder={credProvider === 'ollama' ? 'Not needed for local Ollama' : 'Paste API Key (stored AES-256 encrypted)'}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />

          <input
            type="text"
            value={baseUrlInput}
            onChange={(e) => setBaseUrlInput(e.target.value)}
            placeholder={
              credProvider === 'openai'
                ? 'Base URL (default: https://api.openai.com/v1)'
                : credProvider === 'ollama'
                  ? 'Ollama URL (http://localhost:11434)'
                  : 'Optional custom endpoint'
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />

          <input
            type="text"
            value={testModel}
            onChange={(e) => setTestModel(e.target.value)}
            placeholder="Model name for test"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Save className="h-3.5 w-3.5" /> Save Provider Key
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleTestProvider}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Play className="h-3.5 w-3.5" /> Test Connection
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleApplyProviderToAllTasks(credProvider)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Route LLM Tasks to {credProvider.toUpperCase()}
          </button>
        </div>
      </form>

      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
          <Bot className="h-4 w-4 text-indigo-600" /> Specialist Model Routing (7 Tasks)
        </h2>
        <div className="space-y-3">
          {configs.map((cfg, idx) => (
            <div key={cfg.id} className="grid items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-5">
              <div className="text-sm font-semibold text-slate-900">{cfg.task_name}</div>
              <select
                value={cfg.provider}
                onChange={(e) => {
                  const p = e.target.value;
                  const next = [...configs];
                  next[idx] = { ...cfg, provider: p, model_name: DEFAULT_MODEL_BY_PROVIDER[p] || cfg.model_name };
                  setConfigs(next);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="heuristic">heuristic (Local Offline)</option>
                <option value="openai">openai (OpenAI-Compatible)</option>
                <option value="gemini">gemini</option>
                <option value="anthropic">anthropic</option>
                <option value="ollama">ollama (Local LLM)</option>
              </select>
              <input
                value={cfg.model_name}
                onChange={(e) => {
                  const next = [...configs];
                  next[idx] = { ...cfg, model_name: e.target.value };
                  setConfigs(next);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={cfg.is_enabled}
                  onChange={(e) => {
                    const next = [...configs];
                    next[idx] = { ...cfg, is_enabled: e.target.checked };
                    setConfigs(next);
                  }}
                />
                Enabled
              </label>
              <button
                type="button"
                onClick={() => void handleSaveTask(configs[idx])}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Save className="h-3.5 w-3.5" /> Save
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="mb-3 text-base font-semibold text-slate-900">Recent Model Execution Logs</h2>
        {logs.length === 0 ? (
          <p className="text-sm text-slate-500">No model calls logged yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Task</th>
                  <th className="py-2 pr-4">Provider / Model</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Latency</th>
                  <th className="py-2 pr-4">Tokens</th>
                  <th className="py-2 pr-4">Est. Cost</th>
                  <th className="py-2 pr-4">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.slice(0, 20).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-4 font-medium text-slate-900">{l.task_name}</td>
                    <td className="py-2 pr-4 text-slate-600">
                      {l.provider}:{l.model_name}
                    </td>
                    <td className="py-2 pr-4">
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" /> {l.status}
                      </span>
                    </td>
                    <td className="py-2 pr-4">{l.latency_ms} ms</td>
                    <td className="py-2 pr-4">{l.prompt_tokens + l.completion_tokens}</td>
                    <td className="py-2 pr-4">${Number(l.estimated_cost_usd).toFixed(4)}</td>
                    <td className="py-2 pr-4 text-amber-700">{l.error_message || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
