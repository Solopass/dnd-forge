import { useState } from 'react';
import {
  AI_VIBE_PRESETS,
  AiDesignTarget,
  AiThemeParseResult,
  buildAiThemePrompt,
  isAllowedLocalOrHttpsEndpoint,
  parseAiThemeResponse,
  readAiEndpointSettings,
  saveAiEndpointSettings,
} from '../engine/ai-theme-prompt';
import { autoFixContrastHex, computeContrastRatio } from '../engine/themes';
import { ThemeDefinition } from '../types/theme';
import { WorkspaceLayoutConfig } from '../types/layout';

interface ThemeAiDesignerTabProps {
  activeTheme: ThemeDefinition;
  activeLayout: WorkspaceLayoutConfig;
  onSaveCustomTheme: (theme: ThemeDefinition) => void;
  onApplyTheme: (theme: ThemeDefinition) => void;
  onApplyLayout: (layout: WorkspaceLayoutConfig) => void;
  onFlashNotice: (msg: string) => void;
  onLog: (msg: string, tone?: 'info' | 'warn') => void;
}

const MOOD_TAGS = [
  'Cozy',
  'Grimdark',
  'Arcane',
  'Neon',
  'Tactical',
  'Parchment',
  'High Contrast',
  'Compact',
  'Rounded',
  'Sharp',
  'Minimal',
];

export function ThemeAiDesignerTab({
  activeTheme,
  activeLayout,
  onSaveCustomTheme,
  onApplyTheme,
  onApplyLayout,
  onFlashNotice,
  onLog,
}: ThemeAiDesignerTabProps) {
  const [description, setDescription] = useState('');
  const [target, setTarget] = useState<AiDesignTarget>('both');
  const [schemePref, setSchemePref] = useState<'auto' | 'dark' | 'light'>('auto');
  const [selectedMoods, setSelectedMoods] = useState<string[]>([]);
  const [promptPreview, setPromptPreview] = useState('');
  const [responseInput, setResponseInput] = useState('');
  const [parsed, setParsed] = useState<AiThemeParseResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [endpointUrl, setEndpointUrl] = useState(() => readAiEndpointSettings().baseUrl);
  const [endpointModel, setEndpointModel] = useState(() => readAiEndpointSettings().model);
  const [generating, setGenerating] = useState(false);

  const toggleMood = (tag: string) => {
    setSelectedMoods((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const buildCurrentPrompt = () =>
    buildAiThemePrompt({
      description,
      target,
      moods: selectedMoods,
      colorScheme: schemePref,
      currentTheme: activeTheme,
      currentLayout: activeLayout,
    });

  const handleCopyPrompt = async () => {
    const prompt = buildCurrentPrompt();
    setPromptPreview(prompt);
    setErrorMsg('');
    try {
      await navigator.clipboard.writeText(prompt);
      onFlashNotice('Copied AI prompt! Paste it into any AI chat.');
    } catch {
      onFlashNotice('Generated prompt below — copy it into your AI chat.');
    }
  };

  const handlePreviewResponse = (raw = responseInput) => {
    setErrorMsg('');
    try {
      const result = parseAiThemeResponse(raw);
      setParsed(result);
      if (result.theme) {
        onApplyTheme(result.theme);
      }
      onFlashNotice('Live preview applied! Review and save below.');
    } catch (err) {
      setParsed(null);
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      onLog(`AI theme import failed: ${msg}`, 'warn');
    }
  };

  const handleGenerateLocal = async () => {
    setErrorMsg('');
    if (!isAllowedLocalOrHttpsEndpoint(endpointUrl)) {
      setErrorMsg('Endpoint must be http://127.0.0.1 / localhost or an https:// URL.');
      return;
    }
    saveAiEndpointSettings({ baseUrl: endpointUrl, model: endpointModel });
    const prompt = buildCurrentPrompt();
    setPromptPreview(prompt);
    setGenerating(true);
    try {
      const base = endpointUrl.replace(/\/+$/, '');
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: endpointModel.trim() || 'sol-fast',
          messages: [
            { role: 'system', content: 'Return ONLY valid JSON inside a ```json code block.' },
            { role: 'user', content: prompt },
          ],
          max_tokens: 1800,
        }),
      });
      if (!res.ok) {
        throw new Error(`Endpoint responded HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content ?? '';
      if (!content.trim()) throw new Error('Endpoint returned an empty reply.');
      setResponseInput(content);
      handlePreviewResponse(content);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(`Local AI request failed: ${msg}. You can still copy the prompt above into any AI chat.`);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="forge-stack">
      <div className="card forge-stack">
        <div className="forge-row-between wrap gap-2">
          <div className="forge-section-label">1. DESCRIBE YOUR DREAM THEME OR LAYOUT</div>
          <div className="pill-row">
            {(['theme', 'layout', 'both'] as AiDesignTarget[]).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={target === t}
                className={`pill ${target === t ? 'active' : ''}`}
                onClick={() => setTarget(t)}
              >
                {t === 'both' ? 'Theme + Layout' : t === 'theme' ? 'Colors Only' : 'Layout Only'}
              </button>
            ))}
          </div>
        </div>

        <div className="forge-row wrap gap-2">
          {AI_VIBE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="btn btn-sm btn-subtle-tinted"
              onClick={() => {
                setDescription(preset.description);
                setSelectedMoods(preset.moods);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <textarea
          aria-label="Describe the color scheme or layout you want"
          rows={3}
          className="forge-input"
          placeholder='e.g. "Warm candlelit tavern parchment with deep espresso panels, brass gold accents, and colorful semantic buttons"'
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <div className="forge-row-between wrap gap-2">
          <div className="pill-row">
            {MOOD_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                aria-pressed={selectedMoods.includes(tag)}
                className={`pill theme-ai-mood-btn ${selectedMoods.includes(tag) ? 'active' : ''}`}
                onClick={() => toggleMood(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
          <div className="pill-row">
            {(['auto', 'dark', 'light'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={schemePref === s}
                className={`pill ${schemePref === s ? 'active' : ''}`}
                onClick={() => setSchemePref(s)}
              >
                {s === 'auto' ? 'Auto' : s === 'dark' ? 'Dark' : 'Light'}
              </button>
            ))}
          </div>
        </div>

        <div className="forge-row wrap gap-2">
          <button type="button" className="btn btn-purple" onClick={() => void handleCopyPrompt()}>
            Copy AI Prompt (Works with Any AI)
          </button>
          <button
            type="button"
            className="btn btn-info"
            onClick={() => setPromptPreview(buildCurrentPrompt())}
          >
            View Prompt
          </button>
        </div>

        {promptPreview && (
          <textarea
            aria-label="Generated AI prompt"
            readOnly
            rows={5}
            className="forge-input tabular"
            value={promptPreview}
          />
        )}
      </div>

      <div className="card forge-stack">
        <div className="forge-section-label">2. PASTE AI RESPONSE &amp; LIVE PREVIEW</div>
        <textarea
          aria-label="Paste AI JSON response or FORGE-UI code"
          rows={5}
          className="forge-input tabular"
          placeholder="Paste the JSON returned by ChatGPT, Claude, Gemini, or your local AI (or a FORGE-UI:... code)..."
          value={responseInput}
          onChange={(e) => setResponseInput(e.target.value)}
        />
        <div className="forge-row wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => handlePreviewResponse()}>
            Parse &amp; Live Preview
          </button>
          <button
            type="button"
            className="btn btn-warning"
            onClick={() => {
              setResponseInput('');
              setParsed(null);
              setErrorMsg('');
            }}
          >
            Clear
          </button>
        </div>

        {errorMsg && <div className="theme-ai-error" role="alert">{errorMsg}</div>}

        {parsed && (
          <div className="subpanel forge-stack theme-preview-box">
            <div className="forge-row wrap gap-2">
              {parsed.theme && (
                <span className="badge">Theme: {parsed.theme.name}</span>
              )}
              {parsed.layout && (
                <span className="badge">Layout: {parsed.layout.name}</span>
              )}
              {parsed.contrastRatio !== undefined && (
                <span
                  className={`badge tabular ${
                    parsed.contrastRatio < 4.5 ? 'theme-contrast--low' : 'theme-contrast--ok'
                  }`}
                >
                  Contrast {parsed.contrastRatio}:1
                </span>
              )}
            </div>

            {parsed.warnings.map((w, i) => (
              <div key={i} className="theme-ai-warning">{w}</div>
            ))}

            <div className="forge-row wrap gap-2">
              {parsed.theme && parsed.contrastRatio !== undefined && parsed.contrastRatio < 4.5 && (
                <button
                  type="button"
                  className="btn btn-warning"
                  onClick={() => {
                    const fixedText = autoFixContrastHex(parsed.theme!.tokens.bgSurface);
                    const fixed: ThemeDefinition = {
                      ...parsed.theme!,
                      tokens: {
                        ...parsed.theme!.tokens,
                        textPrimary: fixedText,
                      },
                    };
                    const nextRatio = computeContrastRatio(fixedText, fixed.tokens.bgSurface);
                    setParsed({
                      ...parsed,
                      theme: fixed,
                      contrastRatio: nextRatio,
                      warnings:
                        nextRatio < 4.5
                          ? [`Text contrast is still low (${nextRatio}:1). Pick a darker or lighter surface.`]
                          : [],
                    });
                    onApplyTheme(fixed);
                  }}
                >
                  Auto-Fix Contrast
                </button>
              )}
              {parsed.theme && parsed.layout && (
                <button
                  type="button"
                  className="btn btn-success"
                  onClick={() => {
                    onSaveCustomTheme(parsed.theme!);
                    onApplyTheme(parsed.theme!);
                    onApplyLayout(parsed.layout!);
                    onFlashNotice(`Saved & applied "${parsed.theme!.name}" + "${parsed.layout!.name}"!`);
                  }}
                >
                  Save &amp; Apply Both
                </button>
              )}
              {parsed.theme && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    onSaveCustomTheme(parsed.theme!);
                    onApplyTheme(parsed.theme!);
                    onFlashNotice(`Saved & applied theme "${parsed.theme!.name}"!`);
                  }}
                >
                  Save &amp; Apply Theme
                </button>
              )}
              {parsed.layout && (
                <button
                  type="button"
                  className="btn btn-teal"
                  onClick={() => {
                    onApplyLayout(parsed.layout!);
                    onFlashNotice(`Applied layout "${parsed.layout!.name}"!`);
                  }}
                >
                  Apply Layout
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <details className="theme-override-group">
        <summary>
          <span>Optional: Generate Directly with a Local OpenAI-Compatible Endpoint</span>
          <span className="badge">Local only</span>
        </summary>
        <div className="theme-override-group-body forge-stack">
          <div className="forge-muted text-sm">
            Works with llama.cpp router (<code>http://127.0.0.1:11440/v1</code>), Ollama, or LM Studio. Saved only in this browser&apos;s localStorage.
          </div>
          <div className="forge-grid-2">
            <label className="forge-field">
              <span className="forge-label">ENDPOINT URL</span>
              <input
                type="url"
                className="forge-input tabular"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="http://127.0.0.1:11440/v1"
              />
            </label>
            <label className="forge-field">
              <span className="forge-label">MODEL ID</span>
              <input
                type="text"
                className="forge-input tabular"
                value={endpointModel}
                onChange={(e) => setEndpointModel(e.target.value)}
                placeholder="sol-fast"
              />
            </label>
          </div>
          <div className="forge-row wrap gap-2">
            <button
              type="button"
              className="btn btn-purple"
              disabled={generating}
              onClick={() => void handleGenerateLocal()}
            >
              {generating ? 'Generating…' : 'Generate via Endpoint'}
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}
