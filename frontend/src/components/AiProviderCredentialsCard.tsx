import { useEffect, useState } from 'react';
import { EyeOff, KeyRound, Lock, Play, Save, Trash2, Upload } from 'lucide-react';
import { aiApi, extractErrorMessage, settingsApi } from '../services/api';
import type { AIProviderStatus } from '../types/api';

const DEFAULT_MODEL_BY_PROVIDER: Record<string, string> = {
  gemini: 'gemini-3-flash-preview',
  openai: 'gpt-4o-mini',
  cloudflare: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  anthropic: 'claude-3-5-haiku-latest',
  ollama: 'llama3.2',
  heuristic: 'deterministic-v1',
};

interface AiProviderCredentialsCardProps {
  providers?: AIProviderStatus[];
  onProvidersChanged?: (providers: AIProviderStatus[]) => void;
  onSuccess?: (msg: string) => void;
  onError?: (msg: string) => void;
  onRouteAllTasks?: (provider: string) => Promise<void> | void;
  showAllStatusCards?: boolean;
}

export function AiProviderCredentialsCard({
  providers: controlledProviders,
  onProvidersChanged,
  onSuccess,
  onError,
  onRouteAllTasks,
  showAllStatusCards = true,
}: AiProviderCredentialsCardProps) {
  const [internalProviders, setInternalProviders] = useState<AIProviderStatus[]>([]);
  const [credProvider, setCredProvider] = useState('openai');
  const [apiUrlInput, setApiUrlInput] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [testModel, setTestModel] = useState(DEFAULT_MODEL_BY_PROVIDER.openai);
  const [busy, setBusy] = useState(false);

  const providers = controlledProviders ?? internalProviders;

  const refreshProviders = async () => {
    const list = await settingsApi.getAiProviders();
    setInternalProviders(list);
    onProvidersChanged?.(list);
  };

  useEffect(() => {
    if (!controlledProviders) {
      void refreshProviders().catch((err) => onError?.(extractErrorMessage(err)));
    }
  }, [controlledProviders]);

  const selectedStatus = providers.find((p) => p.name === credProvider);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiUrlInput.trim() && !apiKeyInput.trim()) {
      onError?.('Enter a new API URL or API Key to save or overwrite.');
      return;
    }
    setBusy(true);
    onError?.('');
    try {
      await settingsApi.saveAiProvider({
        provider: credProvider,
        base_url: apiUrlInput.trim() || undefined,
        api_key: apiKeyInput.trim() || undefined,
        is_enabled: true,
      });
      setApiUrlInput('');
      setApiKeyInput('');
      await refreshProviders();
      onSuccess?.(
        `Saved encrypted write-only API settings for '${credProvider}'. Stored URL/key values are hidden and cannot be viewed.`
      );
    } catch (err) {
      onError?.(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUploadConfigFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    onError?.('');
    try {
      const res = await settingsApi.uploadAiProviderConfig(file, credProvider);
      setInternalProviders(res.providers);
      onProvidersChanged?.(res.providers);
      setApiUrlInput('');
      setApiKeyInput('');
      onSuccess?.(
        `Uploaded encrypted write-only config for: ${res.savedProviders.join(', ')}. Values are hidden and only replaceable.`
      );
    } catch (err) {
      onError?.(extractErrorMessage(err));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleTest = async () => {
    setBusy(true);
    onError?.('');
    try {
      const res = await aiApi.testProvider({ provider: credProvider, model_name: testModel });
      onSuccess?.(`${credProvider} (${testModel}): ${res.message} (${res.latencyMs} ms)`);
    } catch (err) {
      onError?.(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    if (!window.confirm(`Remove saved API URL and key for '${credProvider}'?`)) return;
    setBusy(true);
    onError?.('');
    try {
      const res = await settingsApi.clearAiProvider(credProvider);
      setInternalProviders(res.providers);
      onProvidersChanged?.(res.providers);
      setApiUrlInput('');
      setApiKeyInput('');
      onSuccess?.(`Cleared saved API URL and key for '${credProvider}'.`);
    } catch (err) {
      onError?.(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRouteAll = async () => {
    setBusy(true);
    onError?.('');
    try {
      if (onRouteAllTasks) {
        await onRouteAllTasks(credProvider);
      } else {
        const configs = await aiApi.models();
        const defaultModel = testModel.trim() || DEFAULT_MODEL_BY_PROVIDER[credProvider] || 'gpt-4o-mini';
        for (const cfg of configs) {
          if (cfg.task_name === 'embeddings' || cfg.task_name === 'reranker') continue;
          await aiApi.updateConfig({
            ...cfg,
            provider: credProvider,
            model_name: defaultModel,
            is_enabled: true,
          });
        }
        onSuccess?.(`Switched all LLM tasks to '${credProvider}' (${defaultModel}) with automatic heuristic fallback.`);
      }
    } catch (err) {
      onError?.(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {showAllStatusCards && providers.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {providers.map((p) => (
            <div key={p.name} className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <div className="flex items-center justify-between font-semibold text-slate-900">
                <span className="uppercase">{p.name}</span>
                <span
                  className={`rounded-full px-2 py-0.5 ${
                    p.configured ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {p.configured ? 'Configured' : 'Not Set'}
                </span>
              </div>
              <div className="mt-1.5 space-y-0.5 text-slate-500">
                {p.note ? (
                  <span>{p.note}</span>
                ) : (
                  <>
                    <div className="flex items-center gap-1">
                      <EyeOff className="h-3 w-3 shrink-0 text-slate-400" />
                      <span>URL: {p.hasBaseUrl ? 'Saved (Hidden)' : p.source === 'env' ? 'From .env (Hidden)' : 'Default'}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Lock className="h-3 w-3 shrink-0 text-slate-400" />
                      <span>Key: {p.hasApiKey ? 'Saved (Hidden)' : p.source === 'env' ? 'From .env (Hidden)' : 'Not set'}</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <KeyRound className="h-4 w-4 text-indigo-600" /> AI API URL &amp; Key (Write-Only Encrypted)
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
            <EyeOff className="h-3 w-3" /> Read-protected: update only, never revealed
          </span>
        </div>
        <p className="mb-4 text-xs text-slate-500">
          Paste or upload a <code>.env</code> / <code>.json</code> file containing your AI API URL and API key. Values are AES-256 encrypted at rest and never sent back to the browser — once uploaded, nobody can view the saved URL or key, only overwrite or clear them.
        </p>

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">AI Provider</label>
            <select
              value={credProvider}
              onChange={(e) => {
                const p = e.target.value;
                setCredProvider(p);
                setTestModel(DEFAULT_MODEL_BY_PROVIDER[p] || '');
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="openai">OpenAI / Compatible (Groq, OpenRouter)</option>
              <option value="cloudflare">Cloudflare Workers AI</option>
              <option value="gemini">Google Gemini</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="ollama">Ollama (Local / Custom URL)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              API URL {selectedStatus?.hasBaseUrl ? '(Configured — Hidden)' : ''}
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={apiUrlInput}
              onChange={(e) => setApiUrlInput(e.target.value)}
              placeholder={
                selectedStatus?.hasBaseUrl
                  ? 'Saved & hidden — enter new URL to update'
                  : credProvider === 'ollama'
                    ? 'http://localhost:11434'
                    : 'https://api.openai.com/v1'
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              API Key {selectedStatus?.hasApiKey ? '(Configured — Hidden)' : ''}
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={
                selectedStatus?.hasApiKey
                  ? 'Saved & hidden — enter new key to update'
                  : credProvider === 'ollama'
                    ? 'Optional for local Ollama'
                    : 'Paste API Key'
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Model Name (for Test / Use)</label>
            <input
              type="text"
              value={testModel}
              onChange={(e) => setTestModel(e.target.value)}
              placeholder="Model name"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {selectedStatus?.hasBaseUrl || selectedStatus?.hasApiKey ? 'Update / Overwrite API Settings' : 'Save API Settings'}
          </button>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
            <Upload className="h-3.5 w-3.5" />
            Upload .env / .json File
            <input
              type="file"
              accept=".env,.json,.txt"
              onChange={handleUploadConfigFile}
              className="hidden"
              disabled={busy}
            />
          </label>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTest()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" /> Test Connection
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRouteAll()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Use {credProvider.toUpperCase()} for AI Tasks
          </button>

          {selectedStatus?.source === 'user' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleClear()}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear Saved
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
