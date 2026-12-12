import { useEffect, useState } from 'react';
import { Bot, CheckCircle2, ChevronDown, ChevronUp, RotateCcw, Save } from 'lucide-react';
import { AiProviderCredentialsCard } from '../components/AiProviderCredentialsCard';
import { ErrorBanner, LoadingState, PageHeader } from '../components/Badges';
import { aiApi, extractErrorMessage } from '../services/api';
import type { AIProviderStatus, ModelConfigDto } from '../types/api';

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
  gemini: 'gemini-3-flash-preview',
  openai: 'gpt-4o-mini',
  cloudflare: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  anthropic: 'claude-3-5-haiku-latest',
  ollama: 'llama3.2',
  heuristic: 'deterministic-v1',
};

export function AIConfigurationPage() {
  const [configs, setConfigs] = useState<ModelConfigDto[]>([]);
  const [providers, setProviders] = useState<AIProviderStatus[]>([]);
  const [logs, setLogs] = useState<ExecLog[]>([]);
  const [expandedTask, setExpandedTask] = useState<string | null>('application_assistant');
  const [loading, setLoading] = useState(true);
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
    setError(null);
    setMessage(null);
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
  };

  if (loading) return <LoadingState label="Loading AI model router..." />;

  return (
    <div>
      <PageHeader
        title="Multi-Model AI Configuration"
        subtitle="Configure write-only encrypted AI API URLs/keys or local Ollama, test connections, and route each specialist task."
      />

      <ErrorBanner message={error} />
      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      <div className="mb-6">
        <AiProviderCredentialsCard
          providers={providers}
          onProvidersChanged={setProviders}
          onSuccess={(msg) => {
            setError(null);
            setMessage(msg);
          }}
          onError={(msg) => setError(msg || null)}
          onRouteAllTasks={handleApplyProviderToAllTasks}
        />
      </div>

      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Bot className="h-4 w-4 text-indigo-600" /> Specialist Model Routing &amp; Function Commands ({configs.length} Tasks)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Each AI function runs with its own strict formatting command (and auto-mail sanitizer). Expand any task to customize its AI rules.
            </p>
          </div>
        </div>
        <div className="space-y-3">
          {configs.map((cfg, idx) => {
            const isExpanded = expandedTask === cfg.task_name;
            const extra = cfg.extra_config || {};
            const defaultCmd = typeof extra.default_command === 'string' ? extra.default_command : '';
            const customCmd = typeof extra.custom_command === 'string' ? extra.custom_command : '';
            const mailCmd = typeof extra.mail_command === 'string' ? extra.mail_command : '';

            return (
              <div key={cfg.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="grid items-center gap-3 sm:grid-cols-6">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{cfg.task_name}</div>
                    {typeof extra.description === 'string' && (
                      <div className="text-[11px] text-slate-500 line-clamp-1">{extra.description}</div>
                    )}
                  </div>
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
                    <option value="openai">openai (OpenAI-Compatible / Groq)</option>
                    <option value="cloudflare">cloudflare (Workers AI)</option>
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
                    onClick={() => setExpandedTask(isExpanded ? null : cfg.task_name)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    AI Command
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveTask(configs[idx])}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Save className="h-3.5 w-3.5" /> Save
                  </button>
                </div>

                {isExpanded && (
                  <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
                    {defaultCmd && (
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Built-in Function Command (Active Baseline)
                        </label>
                        <pre className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-600">
                          {defaultCmd}
                        </pre>
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Custom Command Rules for <span className="font-mono text-indigo-700">{cfg.task_name}</span>
                      </label>
                      <textarea
                        rows={2}
                        value={customCmd}
                        onChange={(e) => {
                          const next = [...configs];
                          next[idx] = {
                            ...cfg,
                            extra_config: { ...extra, custom_command: e.target.value },
                          };
                          setConfigs(next);
                        }}
                        placeholder={`Optional custom instructions appended to ${cfg.task_name} (e.g., concise bullet style, tone, formatting constraints)...`}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>

                    {cfg.task_name === 'application_assistant' && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-indigo-900">
                          Auto-Mail &amp; Follow-Up Specific Command (HR Emails)
                        </label>
                        <textarea
                          rows={2}
                          value={mailCmd}
                          onChange={(e) => {
                            const next = [...configs];
                            next[idx] = {
                              ...cfg,
                              extra_config: { ...extra, mail_command: e.target.value },
                            };
                            setConfigs(next);
                          }}
                          placeholder="e.g., Keep HR emails under 130 words, write in clean plain text paragraphs with zero markdown, highlight 2 verified React/Node projects."
                          className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                    )}

                    {(customCmd || mailCmd) && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...configs];
                          next[idx] = {
                            ...cfg,
                            extra_config: { ...extra, custom_command: '', mail_command: '' },
                          };
                          setConfigs(next);
                          void handleSaveTask(next[idx]);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        <RotateCcw className="h-3 w-3" /> Reset Custom Command to Default
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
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
