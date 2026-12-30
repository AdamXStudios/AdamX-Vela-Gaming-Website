import { useRef, useState } from 'react';
import { BookOpen, Calculator, Check, Download, EyeOff, FileText, FlaskConical, GraduationCap, Layers, Moon, MousePointer2, RefreshCw, RotateCcw, Sparkles, Sun, Upload } from 'lucide-react';
import type { AccentColorId, CursorStyleId, PanicDisguisePreset, ProxyEngineMode, SearchEngineId, VelaSettings } from '../types';
import type { ProxySwStatus } from '../lib/proxySw';
import { CLOAK_PRESETS, SEARCH_ENGINES, isChemistryDisguiseEmail } from '../lib/proxy';
import { exportVelaBackup, importVelaBackup } from '../lib/storage';

interface SettingsViewProps {
  settings: VelaSettings;
  swStatus: ProxySwStatus;
  userEmail?: string;
  isRootAdminEmail?: boolean;
  onUpdateSettings: (patch: Partial<VelaSettings>) => void;
  onResetProxySession: () => Promise<boolean>;
  onTriggerPanic: () => void;
  onResetAllData: () => void;
  onImportBackup?: (result: ReturnType<typeof importVelaBackup>) => void;
  onReplaySetup?: () => void;
  onReplayTutorial?: () => void;
}

const PANIC_KEY_OPTIONS = [
  { value: '`', label: 'Backtick (`)' },
  { value: 'Escape', label: 'Escape (Esc)' },
  { value: '\\', label: 'Backslash (\\)' },
  { value: 'F9', label: 'Function Key (F9)' },
];

const ACCENT_SWATCHES: Array<{ id: AccentColorId; label: string; hex: string }> = [
  { id: 'emerald', label: 'Emerald', hex: '#10B981' },
  { id: 'blue', label: 'Ocean Blue', hex: '#3B82F6' },
  { id: 'cyan', label: 'Electric Cyan', hex: '#06B6D4' },
  { id: 'amber', label: 'Amber Gold', hex: '#F59E0B' },
  { id: 'violet', label: 'Violet', hex: '#8B5CF6' },
  { id: 'rose', label: 'Crimson Rose', hex: '#F43F5E' },
];

const CURSOR_STYLE_OPTIONS: Array<{
  id: CursorStyleId;
  label: string;
  description: string;
}> = [
  {
    id: 'adaptive',
    label: 'Adamx Adaptive',
    description: '0ms precision dot with velocity-reactive ring that morphs on buttons and text.',
  },
  {
    id: 'precision',
    label: 'Precision Reticle',
    description: 'Minimalist 4-corner targeting bracket that rotates and locks onto interactive controls.',
  },
  {
    id: 'spotlight',
    label: 'Velvet Halo',
    description: 'Crisp center pointer paired with a soft accent aura that illuminates surfaces.',
  },
  {
    id: 'system',
    label: 'System Default',
    description: 'Standard operating system cursor with zero custom pointer overlays.',
  },
];

const PROXY_MODE_OPTIONS: Array<{
  id: ProxyEngineMode;
  title: string;
  description: string;
}> = [
  {
    id: 'service-worker',
    title: 'Service Worker Engine (Recommended)',
    description:
      'Intercepts dynamic scripts, Shadow DOM styles, Web Workers, and streaming media at the browser network layer for modern sites like Roblox, YouTube, and Discord.',
  },
  {
    id: 'server',
    title: 'Direct Server Fallback',
    description:
      'Routes requests directly through Vela server rewriting without a Service Worker. Useful in restricted private windows.',
  },
];

const DISGUISE_SCREEN_OPTIONS: Array<{
  id: PanicDisguisePreset;
  title: string;
  description: string;
  icon: typeof Calculator;
}> = [
  {
    id: 'chemistry',
    title: 'ChemLab Notes',
    description: 'Molar mass calculator, solution molarity, periodic table & titration lab notes.',
    icon: FlaskConical,
  },
  {
    id: 'math',
    title: 'MathNotes Studio',
    description: 'Working scientific expression calculator and linear algebra lecture notes.',
    icon: Calculator,
  },
  {
    id: 'docs',
    title: 'Class Essay Draft',
    description: 'Editable Google Docs-style primary source analysis paper with word count.',
    icon: FileText,
  },
  {
    id: 'study',
    title: 'BioReview Notes',
    description: 'Interactive cellular energetics flashcards and chapter study checklist.',
    icon: BookOpen,
  },
];

export function SettingsView({
  settings,
  swStatus,
  userEmail,
  isRootAdminEmail = false,
  onUpdateSettings,
  onResetProxySession,
  onTriggerPanic,
  onResetAllData,
  onImportBackup,
  onReplaySetup,
  onReplayTutorial,
}: SettingsViewProps) {
  const [resettingSession, setResettingSession] = useState(false);
  const [sessionResetNotice, setSessionResetNotice] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExportBackup = () => {
    try {
      const payload = exportVelaBackup();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `adamx-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupStatus({ kind: 'ok', text: 'Backup downloaded.' });
    } catch {
      setBackupStatus({ kind: 'err', text: 'Could not export backup file.' });
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importVelaBackup(text);
      if (!res.ok) {
        setBackupStatus({ kind: 'err', text: res.error || 'Invalid backup file.' });
        return;
      }
      onImportBackup?.(res);
      setBackupStatus({ kind: 'ok', text: 'Backup restored! Bookmarks, notes, favorites & settings synced.' });
    } catch {
      setBackupStatus({ kind: 'err', text: 'Could not read selected file.' });
    }
  };

  const handleResetSession = async () => {
    setResettingSession(true);
    setSessionResetNotice(false);
    await onResetProxySession();
    setResettingSession(false);
    setSessionResetNotice(true);
    window.setTimeout(() => setSessionResetNotice(false), 3000);
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-7 md:px-10 md:py-8 bg-[#F6F7F9] dark:bg-[#07090D]">
      <div className="mx-auto max-w-4xl space-y-10 pb-12 adamx-view-enter">
        {/* Header */}
        <div className="border-b border-zinc-200/80 dark:border-white/[0.07] pb-6">
          <h1 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Workspace Settings
          </h1>
          <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-400">
            Configure the proxy transport engine, tab cloaking, panic disguise shortcuts, search engine, and appearance. All preferences stay local on this device.
          </p>
        </div>

        {/* Section 0: Proxy Engine */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Proxy Engine
              </h2>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                Choose how Vela routes heavy JavaScript apps, WebSockets, and video streams.
              </p>
            </div>
            <span className="inline-flex items-center gap-2 text-xs font-mono text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
              <Layers className="h-3.5 w-3.5 text-emerald-500" />
              <span>
                {settings.proxyEngineMode === 'service-worker' && swStatus === 'active'
                  ? 'Service Worker Ready'
                  : settings.proxyEngineMode === 'service-worker' && swStatus === 'registering'
                    ? 'Initializing Engine'
                    : 'Direct Server Active'}
              </span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PROXY_MODE_OPTIONS.map((opt) => {
              const selected = settings.proxyEngineMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ proxyEngineMode: opt.id })}
                  className={`flex items-start justify-between gap-3 p-4 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'bg-emerald-600/10 border-emerald-500/80'
                      : 'adamx-panel hover:border-zinc-300 dark:hover:border-white/[0.14]'
                  }`}
                >
                  <div>
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {opt.title}
                    </div>
                    <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      {opt.description}
                    </div>
                  </div>
                  {selected && (
                    <Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="adamx-panel rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Reset Proxy Session &amp; Cookies
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Clear upstream site cookies and cached proxy state if a site gets stuck on a login or security check.
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {sessionResetNotice && (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  Session cleared
                </span>
              )}
              <button
                type="button"
                disabled={resettingSession}
                onClick={handleResetSession}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-white/[0.08] hover:bg-zinc-800 dark:hover:bg-white/[0.14] text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${resettingSession ? 'animate-spin' : ''}`} />
                <span>{resettingSession ? 'Clearing...' : 'Reset Session'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Section 1: Tab Cloaking */}
        <section className="space-y-4 border-t border-zinc-200/80 dark:border-white/[0.07] pt-8">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Tab Cloaking
            </h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Instantly change the browser tab title and icon to blend in with study or productivity tabs.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {CLOAK_PRESETS.map((preset) => {
              const isSelected =
                settings.cloakPresetId === preset.id && !settings.customCloakTitle;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      cloakPresetId: preset.id,
                      customCloakTitle: '',
                    })
                  }
                  className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border text-left transition-colors ${
                    isSelected
                      ? 'bg-emerald-600/10 border-emerald-500/80 text-zinc-900 dark:text-zinc-50'
                      : 'adamx-panel text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-white/[0.14]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <img
                      src={preset.faviconSvg}
                      alt={preset.label}
                      className="h-6 w-6 rounded shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium truncate">
                        {preset.label}
                      </span>
                      <span className="block text-xs text-zinc-500 dark:text-zinc-400 truncate">
                        {preset.title}
                      </span>
                    </span>
                  </span>
                  {isSelected && (
                    <Check className="h-4 w-4 text-emerald-500 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="adamx-panel rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <label
              htmlFor="custom-cloak-title"
              className="text-sm font-medium text-zinc-700 dark:text-zinc-300 whitespace-nowrap"
            >
              Custom Tab Title
            </label>
            <input
              id="custom-cloak-title"
              type="text"
              value={settings.customCloakTitle}
              onChange={(e) =>
                onUpdateSettings({ customCloakTitle: e.target.value })
              }
              placeholder="Override preset title (e.g. Biology Lab Report)"
              className="flex-1 h-9 px-3 rounded-lg text-sm bg-zinc-50 dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
            />
            {settings.customCloakTitle && (
              <button
                type="button"
                onClick={() => onUpdateSettings({ customCloakTitle: '' })}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.06] whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>
        </section>

        {/* Section 2: Panic Disguise */}
        <section className="space-y-4 border-t border-zinc-200/80 dark:border-white/[0.07] pt-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Panic Key &amp; Study Disguise
              </h2>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                Press your panic shortcut to immediately switch the viewport into a working scientific calculator and algebra notes sheet without closing your open tabs or games.
              </p>
            </div>
            <button
              type="button"
              onClick={onTriggerPanic}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>Preview Disguise</span>
            </button>
          </div>

          <div className="adamx-panel rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.panicEnabled}
                onChange={(e) =>
                  onUpdateSettings({ panicEnabled: e.target.checked })
                }
                className="h-4 w-4 rounded accent-emerald-600"
              />
              <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Enable keyboard panic shortcut
              </span>
            </label>

            <div className="flex items-center gap-2.5">
              <label
                htmlFor="panic-key-select"
                className="text-xs font-medium text-zinc-500 dark:text-zinc-400 whitespace-nowrap"
              >
                Hotkey
              </label>
              <select
                id="panic-key-select"
                value={settings.panicKey}
                disabled={!settings.panicEnabled}
                onChange={(e) => onUpdateSettings({ panicKey: e.target.value })}
                className="h-9 px-3 rounded-lg text-sm font-mono bg-zinc-50 dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 disabled:opacity-45 focus:outline-none focus:border-emerald-500"
              >
                {PANIC_KEY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {(() => {
            const isChemUser = isChemistryDisguiseEmail(userEmail);
            const showChemistryOption =
              isChemUser || isRootAdminEmail || settings.panicDisguisePreset === 'chemistry';
            const visibleDisguises = DISGUISE_SCREEN_OPTIONS.filter(
              (opt) => opt.id !== 'chemistry' || showChemistryOption
            );
            const activeDisguise: PanicDisguisePreset =
              settings.panicDisguisePreset ?? (isChemUser ? 'chemistry' : 'math');
            return (
              <div className="space-y-2.5">
                <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Hide Website Screen
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {visibleDisguises.map((opt) => {
                    const Icon = opt.icon;
                    const selected = activeDisguise === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({ panicDisguisePreset: opt.id })
                        }
                        className={`flex items-start justify-between gap-3 p-4 rounded-xl border text-left transition-colors ${
                          selected
                            ? 'bg-emerald-600/10 border-emerald-500/80'
                            : 'adamx-panel hover:border-zinc-300 dark:hover:border-white/[0.14]'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <Icon
                            className={`h-4 w-4 shrink-0 mt-0.5 ${
                              selected
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-zinc-400 dark:text-zinc-500'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {opt.title}
                            </div>
                            <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                              {opt.description}
                            </div>
                          </div>
                        </div>
                        {selected && (
                          <Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </section>

        {/* Section 3: Search Engine */}
        <section className="space-y-4 border-t border-zinc-200/80 dark:border-white/[0.07] pt-8">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Default Search Engine
            </h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Used when you type search terms into the browser omnibox. Vela Search delivers instant CAPTCHA-free results with direct proxy links.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {SEARCH_ENGINES.map((engine) => {
              const selected = settings.searchEngine === engine.id;
              return (
                <button
                  key={engine.id}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ searchEngine: engine.id as SearchEngineId })
                  }
                  className={`flex items-start justify-between gap-3 p-4 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'bg-emerald-600/10 border-emerald-500/80'
                      : 'adamx-panel hover:border-zinc-300 dark:hover:border-white/[0.14]'
                  }`}
                >
                  <div>
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {engine.name}
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      {engine.description}
                    </div>
                  </div>
                  {selected && (
                    <Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 4: Appearance & Local Data */}
        <section className="space-y-4 border-t border-zinc-200/80 dark:border-white/[0.07] pt-8">
          <h2 className="font-display text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Appearance &amp; Data
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="adamx-panel rounded-xl p-5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Theme Mode
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Switch between dark obsidian and crisp light surfaces.
                </div>
              </div>
              <div className="flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-[#07090D] border border-zinc-200/90 dark:border-white/[0.08] shrink-0">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ theme: 'dark' })}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    settings.theme === 'dark'
                      ? 'bg-zinc-900 dark:bg-white/[0.1] text-white'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>Dark</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ theme: 'light' })}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    settings.theme === 'light'
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>Light</span>
                </button>
              </div>
            </div>

            <div className="adamx-panel rounded-xl p-5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Reset Local Data
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Clear history, bookmarks, favorites, and restore defaults.
                </div>
              </div>
              <button
                type="button"
                onClick={onResetAllData}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          <div className="adamx-panel rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Accent Color
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Changes buttons, highlights, active tabs, and icons across the entire dashboard.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {ACCENT_SWATCHES.map((swatch) => {
                const active = (settings.accentColor ?? 'emerald') === swatch.id;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => onUpdateSettings({ accentColor: swatch.id })}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-emerald-600/12 border-emerald-500 text-zinc-900 dark:text-zinc-50'
                        : 'bg-zinc-50 dark:bg-[#07090D] border-zinc-200/90 dark:border-white/[0.08] text-zinc-600 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-white/[0.16]'
                    }`}
                  >
                    <span
                      style={{ backgroundColor: swatch.hex }}
                      className="h-3 w-3 rounded-full shrink-0"
                    />
                    <span>{swatch.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Cursor Studio */}
          <div className="adamx-panel rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <MousePointer2 className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Custom Mouse Cursor
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    GPU-accelerated pointer that auto-restores inside games, proxied tabs, and Study Disguise.
                  </div>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={Boolean(settings.reducedAnimations)}
                  onChange={(e) =>
                    onUpdateSettings({ reducedAnimations: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded accent-emerald-600"
                />
                <span>Reduced motion</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {CURSOR_STYLE_OPTIONS.map((opt) => {
                const active = (settings.cursorStyle ?? 'adaptive') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ cursorStyle: opt.id })}
                    className={`flex flex-col justify-between gap-3 p-3.5 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-emerald-600/10 border-emerald-500/80 text-zinc-900 dark:text-zinc-50'
                        : 'bg-zinc-50 dark:bg-[#07090D] border-zinc-200/90 dark:border-white/[0.08] text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      {/* Mini Visual Cursor Preview */}
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white dark:bg-[#0E1118] border border-zinc-200/80 dark:border-white/[0.08] shrink-0">
                        {opt.id === 'adaptive' && (
                          <span className="relative flex h-5 w-5 items-center justify-center rounded-full border border-emerald-500">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          </span>
                        )}
                        {opt.id === 'precision' && (
                          <svg viewBox="0 0 24 24" className="h-4 w-4 text-emerald-500" fill="none">
                            <path d="M3 8V3H8M21 8V3H16M3 16V21H8M21 16V21H16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                          </svg>
                        )}
                        {opt.id === 'spotlight' && (
                          <span className="relative flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          </span>
                        )}
                        {opt.id === 'system' && (
                          <MousePointer2 className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                        )}
                      </span>
                      {active && <Check className="h-4 w-4 text-emerald-500 shrink-0" />}
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {opt.label}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                        {opt.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Export / Import Local Backup */}
          <div className="adamx-panel rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Backup &amp; Restore Device Data
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Export or import your bookmarks, favorite games, playtime stats, quick notes, and settings as a single JSON file.
              </div>
              {backupStatus && (
                <div
                  className={`mt-1.5 text-xs font-medium ${
                    backupStatus.kind === 'ok'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {backupStatus.text}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-white/[0.08] hover:bg-zinc-800 dark:hover:bg-white/[0.14] text-white transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-zinc-200/90 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/50 transition-colors whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import</span>
              </button>
            </div>
          </div>

          {(onReplaySetup || onReplayTutorial) && (
            <div className="adamx-panel rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Setup &amp; Interactive Tutorial
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Replay the guided setup assistant or take a quick spotlight walkthrough of adamx features anytime.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
                {onReplayTutorial && (
                  <button
                    type="button"
                    onClick={onReplayTutorial}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-zinc-200/90 dark:border-white/[0.1] text-zinc-700 dark:text-zinc-200 hover:border-emerald-500/50 transition-colors whitespace-nowrap"
                  >
                    <GraduationCap className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Start Tutorial</span>
                  </button>
                )}
                {onReplaySetup && (
                  <button
                    type="button"
                    onClick={onReplaySetup}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Run Setup</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
