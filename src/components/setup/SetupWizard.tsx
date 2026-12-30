import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calculator,
  Check,
  Clock,
  EyeOff,
  FileText,
  FlaskConical,
  Gamepad2,
  Globe,
  Grid2x2,
  Layers,
  MessageSquare,
  Moon,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import type {
  AccentColorId,
  BookmarkItem,
  PanicDisguisePreset,
  ProxyEngineMode,
  SearchEngineId,
  VelaSettings,
  WorkspaceView,
} from '../../types';
import { CURATED_APPS, SEARCH_ENGINES, isChemistryDisguiseEmail } from '../../lib/proxy';
import { AmbientField } from './AmbientField';
import {
  ACCENT_THEMES,
  AccentMotionLivePreview,
  AdamxEmblemAnimation,
  BookmarksLivePreview,
  EngineLivePreview,
  LaunchpadLivePreview,
  PrivacyLivePreview,
  StealthLivePreview,
  ThemeLivePreview,
} from './SetupPreviews';

interface SetupWizardProps {
  settings: VelaSettings;
  bookmarks: BookmarkItem[];
  gamesCount: number;
  userDisplayName?: string;
  userEmail?: string;
  isReplay?: boolean;
  onUpdateSettings: (patch: Partial<VelaSettings>) => void;
  onSetBookmarks: (items: BookmarkItem[]) => void;
  onComplete: (startView: WorkspaceView) => void;
  onSkip: () => void;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

const TOTAL_CONFIG_STEPS = 7;
const LAUNCH_STEP_INDEX = 8;

const CONFIG_STEPS = [
  { id: 'theme', label: 'Theme' },
  { id: 'stealth', label: 'Disguise' },
  { id: 'accent', label: 'Style' },
  { id: 'engine', label: 'Engine' },
  { id: 'bookmarks', label: 'Bookmarks' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'launchpad', label: 'Start' },
] as const;

const PANIC_KEYS = [
  { value: '`', label: 'Backtick (`)' },
  { value: 'Escape', label: 'Escape (Esc)' },
  { value: '\\', label: 'Backslash (\\)' },
  { value: 'F9', label: 'F9' },
];

const DISGUISE_PRESETS: Array<{
  id: PanicDisguisePreset;
  title: string;
  subtitle: string;
  icon: typeof Calculator;
}> = [
  {
    id: 'math',
    title: 'MathNotes Studio',
    subtitle: 'Working scientific calculator & algebra notes',
    icon: Calculator,
  },
  {
    id: 'docs',
    title: 'Class Essay Draft',
    subtitle: 'Editable document page with live word count',
    icon: FileText,
  },
  {
    id: 'study',
    title: 'BioReview Notes',
    subtitle: 'Interactive study flashcards & unit outline',
    icon: BookOpen,
  },
  {
    id: 'chemistry',
    title: 'ChemLab Notes',
    subtitle: 'Molar mass calculator, periodic reference & lab notes',
    icon: FlaskConical,
  },
];

const ACCENT_OPTIONS: AccentColorId[] = [
  'emerald',
  'blue',
  'amber',
  'violet',
  'rose',
];

const STARTER_BOOKMARK_CATALOG: BookmarkItem[] = CURATED_APPS.slice(0, 9).map(
  (item) => ({
    ...item,
    id: `bm-${item.id.replace(/^app-/, '')}`,
  })
);

const BOOKMARK_PACKS: Array<{
  id: string;
  label: string;
  urls: string[];
}> = [
  {
    id: 'balanced',
    label: 'Balanced',
    urls: [
      'https://www.bing.com/',
      'https://en.wikipedia.org/wiki/Main_Page',
      'https://news.ycombinator.com/',
      'https://github.com/trending',
      'https://developer.mozilla.org/en-US/',
    ],
  },
  {
    id: 'study',
    label: 'Study Pack',
    urls: [
      'https://en.wikipedia.org/wiki/Main_Page',
      'https://en.wiktionary.org/wiki/Wiktionary:Main_Page',
      'https://arxiv.org/',
    ],
  },
  {
    id: 'dev',
    label: 'Developer',
    urls: [
      'https://github.com/trending',
      'https://developer.mozilla.org/en-US/',
      'https://news.ycombinator.com/',
      'https://lobste.rs/',
    ],
  },
  {
    id: 'minimal',
    label: 'Minimal',
    urls: [],
  },
];

const LAUNCHPAD_OPTIONS: Array<{
  id: WorkspaceView;
  title: string;
  subtitle: string;
  icon: typeof Globe;
}> = [
  {
    id: 'browser',
    title: 'Private Browser',
    subtitle: 'Multi-tab proxy browsing with bookmarks',
    icon: Globe,
  },
  {
    id: 'games',
    title: 'Games Arcade',
    subtitle: 'Instant-play browser games & favorites',
    icon: Gamepad2,
  },
  {
    id: 'apps',
    title: 'Apps Directory',
    subtitle: 'Curated study, developer, and reference links',
    icon: Grid2x2,
  },
  {
    id: 'chat',
    title: 'Public Chat',
    subtitle: 'Live community messaging and staff channel',
    icon: MessageSquare,
  },
  {
    id: 'polls',
    title: 'Live Polls',
    subtitle: 'Vote and shape what ships next in adamx',
    icon: BarChart3,
  },
];

const slideVariants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? 34 : -34,
    scale: 0.985,
  }),
  center: {
    opacity: 1,
    x: 0,
    scale: 1,
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? -34 : 34,
    scale: 0.985,
  }),
};

export function SetupWizard({
  settings,
  bookmarks,
  gamesCount,
  userDisplayName,
  userEmail,
  isReplay = false,
  onUpdateSettings,
  onSetBookmarks,
  onComplete,
  onSkip,
}: SetupWizardProps) {
  // 0 = welcome, 1..7 = 7 config steps, 8 = choreographed launch finale
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [burstNonce, setBurstNonce] = useState(0);
  const [panicPreviewActive, setPanicPreviewActive] = useState(false);
  const [launchStage, setLaunchStage] = useState(0);
  const [exiting, setExiting] = useState(false);
  const panicTimerRef = useRef<number | null>(null);

  const isChemUser = isChemistryDisguiseEmail(userEmail);
  const accentColor: AccentColorId = settings.accentColor ?? 'emerald';
  const accent = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.emerald;
  const disguisePreset: PanicDisguisePreset =
    settings.panicDisguisePreset ?? (isChemUser ? 'chemistry' : 'math');
  const visibleDisguisePresets = useMemo(
    () =>
      DISGUISE_PRESETS.filter(
        (p) => p.id !== 'chemistry' || isChemUser || disguisePreset === 'chemistry'
      ),
    [isChemUser, disguisePreset]
  );
  const autoPanicOnBlur = Boolean(settings.autoPanicOnBlur);
  const reducedAnimations = Boolean(settings.reducedAnimations);
  const saveBrowsingHistory = settings.saveBrowsingHistory !== false;
  const clearHistoryOnLoad = Boolean(settings.clearHistoryOnLoad);

  const selectedStartView: WorkspaceView =
    settings.defaultStartView &&
    LAUNCHPAD_OPTIONS.some((o) => o.id === settings.defaultStartView)
      ? settings.defaultStartView
      : 'browser';

  const activeEngine = useMemo(
    () =>
      SEARCH_ENGINES.find((e) => e.id === settings.searchEngine) ??
      SEARCH_ENGINES[0],
    [settings.searchEngine]
  );

  const goToStep = useCallback(
    (next: number) => {
      const bounded = Math.max(0, Math.min(LAUNCH_STEP_INDEX, next));
      setDirection(bounded >= step ? 1 : -1);
      setStep(bounded);
      setPanicPreviewActive(false);
    },
    [step]
  );

  const triggerPanicPreview = useCallback(() => {
    if (!settings.panicEnabled) return;
    if (panicTimerRef.current) {
      window.clearTimeout(panicTimerRef.current);
      panicTimerRef.current = null;
    }
    setPanicPreviewActive((prev) => {
      const next = !prev;
      if (next) {
        panicTimerRef.current = window.setTimeout(() => {
          setPanicPreviewActive(false);
        }, 3200);
      }
      return next;
    });
  }, [settings.panicEnabled]);

  useEffect(() => {
    return () => {
      if (panicTimerRef.current) {
        window.clearTimeout(panicTimerRef.current);
      }
    };
  }, []);

  const handleToggleStarterBookmark = (item: BookmarkItem) => {
    const exists = bookmarks.some((b) => b.url === item.url);
    if (exists) {
      onSetBookmarks(bookmarks.filter((b) => b.url !== item.url));
    } else {
      onSetBookmarks([...bookmarks, item]);
    }
  };

  const handleApplyBookmarkPack = (urls: string[]) => {
    if (urls.length === 0) {
      onSetBookmarks([]);
      return;
    }
    const next = STARTER_BOOKMARK_CATALOG.filter((item) =>
      urls.includes(item.url)
    );
    onSetBookmarks(next);
  };

  const handleLaunch = useCallback(() => {
    if (exiting) return;
    setExiting(true);
    setBurstNonce((n) => n + 1);
    window.setTimeout(() => {
      onComplete(selectedStartView);
    }, reducedAnimations ? 160 : 340);
  }, [exiting, onComplete, selectedStartView, reducedAnimations]);

  // Choreographed finalization sequence on Step 8
  useEffect(() => {
    if (step !== LAUNCH_STEP_INDEX) {
      setLaunchStage(0);
      return;
    }
    setBurstNonce((n) => n + 1);
    setLaunchStage(1);
    const interval = reducedAnimations ? 140 : 250;
    const t1 = window.setTimeout(() => setLaunchStage(2), interval);
    const t2 = window.setTimeout(() => setLaunchStage(3), interval * 2);
    const t3 = window.setTimeout(() => setLaunchStage(4), interval * 3);
    const t4 = window.setTimeout(() => setLaunchStage(5), interval * 4);
    const t5 = window.setTimeout(() => {
      setLaunchStage(6);
      setBurstNonce((n) => n + 1);
    }, interval * 5);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
      window.clearTimeout(t5);
    };
  }, [step, reducedAnimations]);

  // Keyboard shortcuts + live Panic Key tester on Step 2
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (step === 2 && settings.panicEnabled && !inInput) {
        if (e.key === settings.panicKey) {
          e.preventDefault();
          triggerPanicPreview();
          return;
        }
      }

      if (inInput) return;

      if (e.key === 'Enter') {
        e.preventDefault();
        if (step < LAUNCH_STEP_INDEX) {
          goToStep(step + 1);
        } else if (launchStage >= 6) {
          handleLaunch();
        }
      } else if (e.key === 'ArrowRight' && step > 0 && step < LAUNCH_STEP_INDEX) {
        e.preventDefault();
        goToStep(step + 1);
      } else if (e.key === 'ArrowLeft' && step > 0 && step < LAUNCH_STEP_INDEX) {
        e.preventDefault();
        goToStep(step - 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    step,
    settings.panicEnabled,
    settings.panicKey,
    triggerPanicPreview,
    goToStep,
    launchStage,
    handleLaunch,
  ]);

  const launchTasks = useMemo(
    () => [
      {
        label: `Applying ${settings.theme === 'dark' ? 'Obsidian Dark' : 'Crisp Light'} theme & ${accent.name} accent`,
      },
      {
        label: `Arming ${
          DISGUISE_PRESETS.find((d) => d.id === disguisePreset)?.title ||
          'MathNotes Studio'
        } disguise (${settings.panicEnabled ? `Key: ${settings.panicKey}` : 'Off'})`,
      },
      {
        label: `Configuring ${activeEngine.name} & ${
          settings.proxyEngineMode === 'service-worker'
            ? 'Service Worker proxy'
            : 'Direct Server relay'
        }`,
      },
      {
        label: `Pinning ${bookmarks.length} quick bookmark${bookmarks.length === 1 ? '' : 's'} & ${
          saveBrowsingHistory ? 'local history' : 'Zero-Trace privacy'
        }`,
      },
      {
        label: `Preparing ${
          LAUNCHPAD_OPTIONS.find((o) => o.id === selectedStartView)?.title ||
          'Private Browser'
        } launchpad`,
      },
    ],
    [
      settings.theme,
      accent.name,
      disguisePreset,
      settings.panicEnabled,
      settings.panicKey,
      activeEngine.name,
      settings.proxyEngineMode,
      bookmarks.length,
      saveBrowsingHistory,
      selectedStartView,
    ]
  );

  const greetingName = userDisplayName?.trim()
    ? userDisplayName.trim().split(' ')[0]
    : '';

  const transitionDuration = reducedAnimations ? 0.16 : 0.36;

  return (
    <MotionConfig reducedMotion={reducedAnimations ? 'always' : 'user'}>
      <motion.div
        initial={{ opacity: 0 }}
        animate={
          exiting
            ? { opacity: 0, scale: reducedAnimations ? 1 : 1.035 }
            : { opacity: 1, scale: 1 }
        }
        transition={{
          duration: exiting ? (reducedAnimations ? 0.16 : 0.34) : 0.42,
          ease: EASE_OUT_EXPO,
        }}
        className="fixed inset-0 z-50 flex flex-col bg-[#FAFAFA] dark:bg-[#0A0C10] text-zinc-900 dark:text-zinc-100 overflow-y-auto transition-colors duration-300"
      >
        {/* Interactive HiDPI Ambient Field */}
        <AmbientField
          theme={settings.theme}
          accentColor={accentColor}
          reducedMotionOverride={reducedAnimations}
          stepIndex={step}
          burstNonce={burstNonce}
        />

        {/* Minimal 3-Zone Top Bar */}
        <header className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 h-16 flex items-center justify-between gap-4 shrink-0">
          {/* Zone 1: Brand Wordmark */}
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <span
              style={{ backgroundColor: accent.hex }}
              className="h-7 w-7 rounded-lg text-white font-display font-bold text-sm flex items-center justify-center transition-colors duration-300"
            >
              A
            </span>
            <span className="font-display text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              adamx
            </span>
          </div>

          {/* Zone 2: Interactive 7-Step Progress Rail */}
          <div className="hidden lg:flex items-center justify-center flex-1 min-w-0">
            <AnimatePresence>
              {step >= 1 && step <= TOTAL_CONFIG_STEPS && (
                <motion.nav
                  aria-label="Setup progress"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
                  className="flex items-center gap-0.5 p-1 rounded-xl bg-zinc-200/70 dark:bg-[#11141B] border border-zinc-200/80 dark:border-zinc-800/80"
                >
                  {CONFIG_STEPS.map((item, idx) => {
                    const stepNum = idx + 1;
                    const isCurrent = step === stepNum;
                    const isDone = step > stepNum;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => goToStep(stepNum)}
                        style={
                          isDone && !isCurrent
                            ? { color: accent.hex }
                            : undefined
                        }
                        className={`relative px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          isCurrent
                            ? 'text-zinc-900 dark:text-zinc-50'
                            : isDone
                              ? 'hover:opacity-80'
                              : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                        }`}
                      >
                        {isCurrent && (
                          <motion.span
                            layoutId="setup-step-pill"
                            transition={{
                              type: 'spring',
                              stiffness: 400,
                              damping: 32,
                            }}
                            className="absolute inset-0 rounded-lg bg-white dark:bg-[#1B202C] shadow-xs border border-zinc-200/70 dark:border-zinc-700/60"
                          />
                        )}
                        <span className="relative z-10 flex items-center gap-1">
                          {isDone && <Check className="h-3 w-3" />}
                          <span>{item.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </motion.nav>
              )}
            </AnimatePresence>
          </div>

          {/* Zone 3: Quiet Escape Action */}
          <div className="flex items-center shrink-0">
            {step < LAUNCH_STEP_INDEX ? (
              <button
                type="button"
                onClick={onSkip}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                {isReplay ? 'Close' : 'Skip setup'}
              </button>
            ) : (
              <span
                className="text-xs font-mono tabular-nums whitespace-nowrap"
                style={{ color: accent.hex }}
              >
                {launchStage >= 6 ? 'Ready' : `${Math.min(launchStage, 5)} / 5`}
              </span>
            )}
          </div>
        </header>

        {/* Compact Progress Bar for Tablets & Mobile (Steps 1–7) */}
        {step >= 1 && step <= TOTAL_CONFIG_STEPS && (
          <div className="relative z-10 lg:hidden px-6 pb-2">
            <div className="h-1 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
              <motion.div
                initial={false}
                animate={{ scaleX: step / TOTAL_CONFIG_STEPS }}
                transition={{ duration: 0.32, ease: EASE_OUT_EXPO }}
                style={{
                  transformOrigin: 'left',
                  backgroundColor: accent.hex,
                }}
                className="h-full w-full"
              />
            </div>
          </div>
        )}

        {/* Main Animated Stage */}
        <main className="relative z-10 flex-1 flex items-center justify-center px-6 sm:px-10 py-6 sm:py-8">
          <div className="w-full max-w-5xl">
            <AnimatePresence mode="wait" custom={direction}>
              {/* STAGE 0: CINEMATIC WELCOME */}
              {step === 0 && (
                <motion.section
                  key="step-welcome"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
                  className="mx-auto max-w-2xl text-center flex flex-col items-center space-y-8 py-4"
                >
                  <AdamxEmblemAnimation
                    size="lg"
                    accentColor={accentColor}
                  />

                  <div className="space-y-4">
                    <motion.h1
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.6,
                        delay: 0.25,
                        ease: EASE_OUT_EXPO,
                      }}
                      className="font-display text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance leading-[1.08]"
                    >
                      {greetingName
                        ? `Welcome to adamx, ${greetingName}.`
                        : 'Welcome to adamx.'}
                    </motion.h1>

                    <motion.p
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.6,
                        delay: 0.38,
                        ease: EASE_OUT_EXPO,
                      }}
                      className="mx-auto max-w-xl text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed text-balance"
                    >
                      Set up your theme, instant about:blank disguise, accent
                      style, proxy engine, bookmarks, and privacy preferences in
                      seven quick steps.
                    </motion.p>
                  </div>

                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.55,
                      delay: 0.5,
                      ease: EASE_OUT_EXPO,
                    }}
                    className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:text-sm text-zinc-500 dark:text-zinc-400"
                  >
                    <span>Private Multi-Tab Proxy</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {gamesCount > 0 ? `${gamesCount}+ Arcade Games` : 'Built-In Arcade'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Instant Viewport Disguise</span>
                  </motion.div>

                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.55,
                      delay: 0.6,
                      ease: EASE_OUT_EXPO,
                    }}
                    className="flex flex-col items-center gap-3 pt-2"
                  >
                    <motion.button
                      type="button"
                      whileHover={{ y: -2, scale: 1.015 }}
                      whileTap={{ scale: 0.985 }}
                      transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                      onClick={() => goToStep(1)}
                      className={`group h-12 px-7 rounded-xl text-white font-semibold text-sm sm:text-base flex items-center gap-2.5 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAFAFA] dark:focus-visible:ring-offset-[#0A0C10] ${accent.bgSolid} ${accent.glow}`}
                    >
                      <span>Begin Setup</span>
                      <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                    </motion.button>
                    <span className="text-xs text-zinc-400 dark:text-zinc-500">
                      Press{' '}
                      <kbd className="font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                        Enter
                      </kbd>{' '}
                      to start
                    </span>
                  </motion.div>
                </motion.section>
              )}

              {/* STEP 1: APPEARANCE & THEME */}
              {step === 1 && (
                <motion.section
                  key="step-theme"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: transitionDuration, ease: EASE_OUT_EXPO }}
                  className="grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] gap-8 lg:gap-12 items-center"
                >
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <div
                        className="text-xs font-mono tabular-nums"
                        style={{ color: accent.hex }}
                      >
                        Step 01 / 07 · Appearance
                      </div>
                      <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
                        Choose your workspace atmosphere.
                      </h2>
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        Switch between low-glare obsidian dark or crisp daylight
                        surfaces. The entire workspace updates instantaneously.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {(
                        [
                          {
                            id: 'dark',
                            title: 'Obsidian Dark',
                            desc: 'Deep slate canvas built for focus and low glare.',
                            icon: Moon,
                          },
                          {
                            id: 'light',
                            title: 'Crisp Light',
                            desc: 'Clean high-contrast daylight surfaces that blend right in.',
                            icon: Sun,
                          },
                        ] as const
                      ).map((opt) => {
                        const Icon = opt.icon;
                        const active = settings.theme === opt.id;
                        return (
                          <motion.button
                            key={opt.id}
                            type="button"
                            whileHover={{ y: -2 }}
                            whileTap={{ scale: 0.985 }}
                            onClick={() => onUpdateSettings({ theme: opt.id })}
                            style={
                              active
                                ? {
                                    borderColor: accent.hex,
                                    backgroundColor: `${accent.hex}14`,
                                  }
                                : undefined
                            }
                            className={`relative p-5 rounded-2xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 ${
                              active
                                ? ''
                                : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-3">
                              <div
                                style={
                                  active
                                    ? { backgroundColor: accent.hex, color: '#fff' }
                                    : undefined
                                }
                                className={`h-9 w-9 rounded-xl flex items-center justify-center ${
                                  active
                                    ? ''
                                    : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300'
                                }`}
                              >
                                <Icon className="h-4 w-4" />
                              </div>
                              {active && (
                                <motion.span
                                  initial={{ scale: 0 }}
                                  animate={{ scale: 1 }}
                                  transition={{
                                    type: 'spring',
                                    stiffness: 420,
                                    damping: 22,
                                  }}
                                  style={{ backgroundColor: accent.hex }}
                                  className="h-5 w-5 rounded-full text-white flex items-center justify-center"
                                >
                                  <Check className="h-3 w-3" />
                                </motion.span>
                              )}
                            </div>
                            <div className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                              {opt.title}
                            </div>
                            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                              {opt.desc}
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <ThemeLivePreview
                      theme={settings.theme}
                      accentColor={accentColor}
                    />
                  </div>
                </motion.section>
              )}

              {/* STEP 2: ABOUT:BLANK PANIC DISGUISE (NO FAKE TAB ICON SWAP) */}
              {step === 2 && (
                <motion.section
                  key="step-stealth"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: transitionDuration, ease: EASE_OUT_EXPO }}
                  className="grid grid-cols-1 lg:grid-cols-[1.02fr_0.98fr] gap-8 lg:gap-12 items-center"
                >
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <div
                        className="text-xs font-mono tabular-nums"
                        style={{ color: accent.hex }}
                      >
                        Step 02 / 07 · about:blank Disguise
                      </div>
                      <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
                        Set up your instant Study Disguise.
                      </h2>
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        Since adamx runs inside <span className="font-mono text-xs text-zinc-800 dark:text-zinc-200">about:blank</span>, your tab icon stays neutral automatically. Pick the full-screen cover that appears when you hit your panic key.
                      </p>
                    </div>

                    {/* Disguise Screen Picker */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {visibleDisguisePresets.map((preset) => {
                        const Icon = preset.icon;
                        const selected = disguisePreset === preset.id;
                        return (
                          <motion.button
                            key={preset.id}
                            type="button"
                            whileTap={{ scale: 0.98 }}
                            onClick={() =>
                              onUpdateSettings({
                                panicDisguisePreset: preset.id,
                              })
                            }
                            style={
                              selected
                                ? {
                                    borderColor: accent.hex,
                                    backgroundColor: `${accent.hex}14`,
                                  }
                                : undefined
                            }
                            className={`p-3.5 rounded-xl border text-left transition-colors ${
                              selected
                                ? ''
                                : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <Icon
                              className="h-4 w-4 mb-2"
                              style={{ color: selected ? accent.hex : undefined }}
                            />
                            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-50">
                              {preset.title}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                              {preset.subtitle}
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>

                    {/* Panic Key & Auto-Cover Controls */}
                    <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-4 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="flex items-center gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.panicEnabled}
                            onChange={(e) =>
                              onUpdateSettings({
                                panicEnabled: e.target.checked,
                              })
                            }
                            style={{ accentColor: accent.hex }}
                            className="h-4 w-4 rounded"
                          />
                          <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                            Enable panic hotkey
                          </span>
                        </label>
                        <EyeOff
                          className="h-4 w-4 shrink-0"
                          style={{ color: accent.hex }}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {PANIC_KEYS.map((item) => {
                          const active = settings.panicKey === item.value;
                          return (
                            <button
                              key={item.value}
                              type="button"
                              disabled={!settings.panicEnabled}
                              onClick={() =>
                                onUpdateSettings({ panicKey: item.value })
                              }
                              style={
                                active
                                  ? {
                                      backgroundColor: accent.hex,
                                      borderColor: accent.hex,
                                      color: '#fff',
                                    }
                                  : undefined
                              }
                              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium border transition-colors whitespace-nowrap disabled:opacity-40 ${
                                active
                                  ? ''
                                  : 'bg-[#FAFAFA] dark:bg-[#0A0C10] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-600'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>

                      <label className="pt-2.5 border-t border-zinc-200 dark:border-zinc-800/80 flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoPanicOnBlur}
                          disabled={!settings.panicEnabled}
                          onChange={(e) =>
                            onUpdateSettings({
                              autoPanicOnBlur: e.target.checked,
                            })
                          }
                          style={{ accentColor: accent.hex }}
                          className="h-4 w-4 rounded"
                        />
                        <span className="text-xs text-zinc-600 dark:text-zinc-300">
                          Auto-cover screen whenever you switch to another window
                        </span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <StealthLivePreview
                      disguisePreset={disguisePreset}
                      panicKey={settings.panicKey}
                      panicEnabled={settings.panicEnabled}
                      autoPanicOnBlur={autoPanicOnBlur}
                      panicPreviewActive={panicPreviewActive}
                      accentColor={accentColor}
                      onTestPanic={triggerPanicPreview}
                    />
                  </div>
                </motion.section>
              )}

              {/* STEP 3 (NEW): ACCENT COLOR & MOTION FEEL */}
              {step === 3 && (
                <motion.section
                  key="step-accent"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: transitionDuration, ease: EASE_OUT_EXPO }}
                  className="grid grid-cols-1 lg:grid-cols-[1.02fr_0.98fr] gap-8 lg:gap-12 items-center"
                >
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <div
                        className="text-xs font-mono tabular-nums"
                        style={{ color: accent.hex }}
                      >
                        Step 03 / 07 · Accent &amp; Motion
                      </div>
                      <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
                        Dial in your signature color and feel.
                      </h2>
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        Choose an accent palette and decide whether you want
                        full spring choreography or ultra-snappy minimal motion.
                      </p>
                    </div>

                    {/* Accent Swatch Selector */}
                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Signature Accent
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {ACCENT_OPTIONS.map((id) => {
                          const swatch = ACCENT_THEMES[id];
                          const selected = accentColor === id;
                          return (
                            <motion.button
                              key={id}
                              type="button"
                              whileTap={{ scale: 0.97 }}
                              onClick={() => {
                                onUpdateSettings({ accentColor: id });
                                setBurstNonce((n) => n + 1);
                              }}
                              style={
                                selected
                                  ? {
                                      borderColor: swatch.hex,
                                      backgroundColor: `${swatch.hex}14`,
                                    }
                                  : undefined
                              }
                              className={`flex items-center justify-between gap-2.5 p-3 rounded-xl border text-left transition-colors ${
                                selected
                                  ? ''
                                  : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700'
                              }`}
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <span
                                  style={{ backgroundColor: swatch.hex }}
                                  className="h-4 w-4 rounded-full shrink-0"
                                />
                                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                  {swatch.name}
                                </span>
                              </span>
                              {selected && (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0"
                                  style={{ color: swatch.hex }}
                                />
                              )}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Motion Feel Selector */}
                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Animation Pace
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(
                          [
                            {
                              reduced: false,
                              title: 'Cinematic Springs',
                              desc: 'Fluid ambient field, spring physics, and smooth transitions.',
                              icon: Sparkles,
                            },
                            {
                              reduced: true,
                              title: 'Snappy & Minimal',
                              desc: 'Fast, calm transitions for low-power laptops and focus.',
                              icon: Zap,
                            },
                          ] as const
                        ).map((opt) => {
                          const Icon = opt.icon;
                          const selected = reducedAnimations === opt.reduced;
                          return (
                            <button
                              key={opt.title}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({
                                  reducedAnimations: opt.reduced,
                                })
                              }
                              style={
                                selected
                                  ? {
                                      borderColor: accent.hex,
                                      backgroundColor: `${accent.hex}14`,
                                    }
                                  : undefined
                              }
                              className={`p-3.5 rounded-xl border text-left transition-colors flex items-start gap-3 ${
                                selected
                                  ? ''
                                  : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700'
                              }`}
                            >
                              <Icon
                                className="h-4 w-4 mt-0.5 shrink-0"
                                style={{
                                  color: selected ? accent.hex : undefined,
                                }}
                              />
                              <div>
                                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                  {opt.title}
                                </div>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                                  {opt.desc}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div>
                    <AccentMotionLivePreview
                      accentColor={accentColor}
                      reducedAnimations={reducedAnimations}
                    />
                  </div>
                </motion.section>
              )}

              {/* STEP 4: SEARCH & PROXY ENGINE */}
              {step === 4 && (
                <motion.section
                  key="step-engine"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: transitionDuration, ease: EASE_OUT_EXPO }}
                  className="grid grid-cols-1 lg:grid-cols-[1.04fr_0.96fr] gap-8 lg:gap-12 items-center"
                >
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <div
                        className="text-xs font-mono tabular-nums"
                        style={{ color: accent.hex }}
                      >
                        Step 04 / 07 · Search &amp; Proxy
                      </div>
                      <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
                        Tune how adamx searches and routes the web.
                      </h2>
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        Pick your default omnibox search provider and choose the
                        fastest transport layer for your browser.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Default Search Engine
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {SEARCH_ENGINES.map((engine) => {
                          const selected = settings.searchEngine === engine.id;
                          return (
                            <motion.button
                              key={engine.id}
                              type="button"
                              whileTap={{ scale: 0.98 }}
                              onClick={() =>
                                onUpdateSettings({
                                  searchEngine: engine.id as SearchEngineId,
                                })
                              }
                              style={
                                selected
                                  ? {
                                      borderColor: accent.hex,
                                      backgroundColor: `${accent.hex}14`,
                                    }
                                  : undefined
                              }
                              className={`p-3 rounded-xl border text-left transition-colors ${
                                selected
                                  ? 'text-zinc-900 dark:text-zinc-50'
                                  : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800/80 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold truncate">
                                  {engine.name}
                                </span>
                                {selected && (
                                  <Check
                                    className="h-3.5 w-3.5 shrink-0"
                                    style={{ color: accent.hex }}
                                  />
                                )}
                              </div>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Proxy Engine Mode
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(
                          [
                            {
                              id: 'service-worker' as ProxyEngineMode,
                              title: 'Service Worker',
                              sub: 'Best compatibility for rich modern apps',
                              icon: Layers,
                            },
                            {
                              id: 'server' as ProxyEngineMode,
                              title: 'Direct Server',
                              sub: 'Lightweight server rewriting fallback',
                              icon: Server,
                            },
                          ] as const
                        ).map((opt) => {
                          const Icon = opt.icon;
                          const selected = settings.proxyEngineMode === opt.id;
                          return (
                            <motion.button
                              key={opt.id}
                              type="button"
                              whileTap={{ scale: 0.985 }}
                              onClick={() =>
                                onUpdateSettings({ proxyEngineMode: opt.id })
                              }
                              style={
                                selected
                                  ? {
                                      borderColor: accent.hex,
                                      backgroundColor: `${accent.hex}14`,
                                    }
                                  : undefined
                              }
                              className={`p-3.5 rounded-xl border text-left transition-colors flex items-start gap-3 ${
                                selected
                                  ? ''
                                  : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700'
                              }`}
                            >
                              <Icon
                                className="h-4 w-4 mt-0.5 shrink-0"
                                style={{
                                  color: selected ? accent.hex : undefined,
                                }}
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                  {opt.title}
                                </div>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                                  {opt.sub}
                                </div>
                              </div>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div>
                    <EngineLivePreview
                      engine={activeEngine}
                      proxyMode={settings.proxyEngineMode}
                      accentColor={accentColor}
                    />
                  </div>
                </motion.section>
              )}

              {/* STEP 5 (NEW): QUICK-LAUNCH BOOKMARKS PACK */}
              {step === 5 && (
                <motion.section
                  key="step-bookmarks"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: transitionDuration, ease: EASE_OUT_EXPO }}
                  className="grid grid-cols-1 lg:grid-cols-[1.04fr_0.96fr] gap-8 lg:gap-12 items-center"
                >
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <div
                        className="text-xs font-mono tabular-nums"
                        style={{ color: accent.hex }}
                      >
                        Step 05 / 07 · Quick Bookmarks
                      </div>
                      <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
                        Pin your favorite sites to New Tab.
                      </h2>
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        Start with a preset bundle or toggle individual sites
                        you want ready on every new browser tab.
                      </p>
                    </div>

                    {/* 1-Click Starter Packs */}
                    <div className="flex flex-wrap items-center gap-2">
                      {BOOKMARK_PACKS.map((pack) => (
                        <button
                          key={pack.id}
                          type="button"
                          onClick={() => handleApplyBookmarkPack(pack.urls)}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-600 transition-colors whitespace-nowrap"
                        >
                          {pack.label}
                        </button>
                      ))}
                    </div>

                    {/* Individual Toggle Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {STARTER_BOOKMARK_CATALOG.map((item) => {
                        const pinned = bookmarks.some((b) => b.url === item.url);
                        return (
                          <motion.button
                            key={item.id}
                            type="button"
                            whileTap={{ scale: 0.97 }}
                            onClick={() => handleToggleStarterBookmark(item)}
                            style={
                              pinned
                                ? {
                                    borderColor: accent.hex,
                                    backgroundColor: `${accent.hex}14`,
                                  }
                                : undefined
                            }
                            className={`p-3 rounded-xl border text-left transition-colors ${
                              pinned
                                ? ''
                                : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                {item.title}
                              </span>
                              {pinned && (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0"
                                  style={{ color: accent.hex }}
                                />
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                              {item.category}
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <BookmarksLivePreview
                      selectedBookmarks={bookmarks}
                      accentColor={accentColor}
                    />
                  </div>
                </motion.section>
              )}

              {/* STEP 6 (NEW): PRIVACY & HISTORY HYGIENE */}
              {step === 6 && (
                <motion.section
                  key="step-privacy"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: transitionDuration, ease: EASE_OUT_EXPO }}
                  className="grid grid-cols-1 lg:grid-cols-[1.02fr_0.98fr] gap-8 lg:gap-12 items-center"
                >
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <div
                        className="text-xs font-mono tabular-nums"
                        style={{ color: accent.hex }}
                      >
                        Step 06 / 07 · Privacy &amp; History
                      </div>
                      <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
                        Control what stays saved on this device.
                      </h2>
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        Choose whether adamx keeps a local browsing log for fast
                        revisits or runs in Zero-Trace mode with nothing saved.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(
                        [
                          {
                            save: true,
                            title: 'Save Locally',
                            desc: 'Keep a private history list on this browser so you can reopen pages fast.',
                            icon: Clock,
                          },
                          {
                            save: false,
                            title: 'Zero-Trace Mode',
                            desc: 'Never record visited URLs into the adamx history tab or local storage.',
                            icon: ShieldCheck,
                          },
                        ] as const
                      ).map((opt) => {
                        const Icon = opt.icon;
                        const active = saveBrowsingHistory === opt.save;
                        return (
                          <motion.button
                            key={opt.title}
                            type="button"
                            whileHover={{ y: -2 }}
                            whileTap={{ scale: 0.985 }}
                            onClick={() =>
                              onUpdateSettings({
                                saveBrowsingHistory: opt.save,
                              })
                            }
                            style={
                              active
                                ? {
                                    borderColor: accent.hex,
                                    backgroundColor: `${accent.hex}14`,
                                  }
                                : undefined
                            }
                            className={`p-4 rounded-2xl border text-left transition-colors ${
                              active
                                ? ''
                                : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-2.5">
                              <Icon
                                className="h-4 w-4"
                                style={{
                                  color: active ? accent.hex : undefined,
                                }}
                              />
                              {active && (
                                <Check
                                  className="h-4 w-4"
                                  style={{ color: accent.hex }}
                                />
                              )}
                            </div>
                            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                              {opt.title}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                              {opt.desc}
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>

                    <div className="rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 p-4">
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={clearHistoryOnLoad}
                          onChange={(e) =>
                            onUpdateSettings({
                              clearHistoryOnLoad: e.target.checked,
                            })
                          }
                          style={{ accentColor: accent.hex }}
                          className="h-4 w-4 rounded mt-0.5"
                        />
                        <div>
                          <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                            Auto-clear browsing history every time adamx opens
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                            Starts every fresh session with an empty history tab
                            while keeping your bookmarks and favorite games.
                          </div>
                        </div>
                      </label>
                    </div>
                  </div>

                  <div>
                    <PrivacyLivePreview
                      saveHistory={saveBrowsingHistory}
                      clearOnLoad={clearHistoryOnLoad}
                      accentColor={accentColor}
                    />
                  </div>
                </motion.section>
              )}

              {/* STEP 7: LAUNCHPAD DESTINATION */}
              {step === 7 && (
                <motion.section
                  key="step-launchpad"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: transitionDuration, ease: EASE_OUT_EXPO }}
                  className="grid grid-cols-1 lg:grid-cols-[1.04fr_0.96fr] gap-8 lg:gap-12 items-center"
                >
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <div
                        className="text-xs font-mono tabular-nums"
                        style={{ color: accent.hex }}
                      >
                        Step 07 / 07 · Starting Workspace
                      </div>
                      <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
                        Where should adamx open first?
                      </h2>
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        Pick your default landing tab whenever you launch adamx.
                        You can switch sections anytime from the sidebar.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      {LAUNCHPAD_OPTIONS.map((opt) => {
                        const Icon = opt.icon;
                        const active = selectedStartView === opt.id;
                        return (
                          <motion.button
                            key={opt.id}
                            type="button"
                            whileHover={{ x: 2 }}
                            whileTap={{ scale: 0.99 }}
                            onClick={() =>
                              onUpdateSettings({ defaultStartView: opt.id })
                            }
                            style={
                              active
                                ? {
                                    borderColor: accent.hex,
                                    backgroundColor: `${accent.hex}14`,
                                  }
                                : undefined
                            }
                            className={`w-full flex items-center justify-between gap-4 p-3.5 rounded-xl border text-left transition-colors ${
                              active
                                ? ''
                                : 'bg-white dark:bg-[#11141B] border-zinc-200 dark:border-zinc-800/80 hover:border-zinc-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center gap-3.5 min-w-0">
                              <div
                                style={
                                  active
                                    ? {
                                        backgroundColor: accent.hex,
                                        color: '#fff',
                                      }
                                    : undefined
                                }
                                className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                                  active
                                    ? ''
                                    : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300'
                                }`}
                              >
                                <Icon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 truncate">
                                  {opt.title}
                                </div>
                                <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                                  {opt.subtitle}
                                </div>
                              </div>
                            </div>
                            {active && (
                              <Check
                                className="h-4 w-4 shrink-0"
                                style={{ color: accent.hex }}
                              />
                            )}
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <LaunchpadLivePreview
                      startView={selectedStartView}
                      gamesCount={gamesCount}
                      accentColor={accentColor}
                    />
                  </div>
                </motion.section>
              )}

              {/* STAGE 8: CHOREOGRAPHED LAUNCH FINALE */}
              {step === LAUNCH_STEP_INDEX && (
                <motion.section
                  key="step-launch"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
                  className="mx-auto max-w-lg text-center flex flex-col items-center space-y-6 py-4"
                >
                  <AdamxEmblemAnimation
                    size="md"
                    completed={launchStage >= 6}
                    accentColor={accentColor}
                  />

                  <div className="space-y-2">
                    <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
                      {launchStage >= 6
                        ? 'Your adamx workspace is ready.'
                        : 'Personalizing your workspace...'}
                    </h2>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      {launchStage >= 6
                        ? 'All preferences are saved locally on this device.'
                        : 'Applying your settings right now.'}
                    </p>
                  </div>

                  <div className="w-full rounded-2xl bg-white dark:bg-[#11141B] border border-zinc-200 dark:border-zinc-800/80 divide-y divide-zinc-200/80 dark:divide-zinc-800/80 text-left overflow-hidden">
                    {launchTasks.map((task, idx) => {
                      const done = launchStage > idx + 1 || launchStage >= 6;
                      const active = launchStage === idx + 1;
                      return (
                        <div
                          key={task.label}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <span
                            className={`text-xs sm:text-sm transition-colors ${
                              done
                                ? 'text-zinc-900 dark:text-zinc-100 font-medium'
                                : active
                                  ? 'text-zinc-700 dark:text-zinc-300'
                                  : 'text-zinc-400 dark:text-zinc-500'
                            }`}
                          >
                            {task.label}
                          </span>
                          <div className="h-5 w-5 flex items-center justify-center shrink-0">
                            {done ? (
                              <motion.span
                                initial={{ scale: 0, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={{
                                  type: 'spring',
                                  stiffness: 450,
                                  damping: 24,
                                }}
                                style={{
                                  backgroundColor: `${accent.hex}22`,
                                  color: accent.hex,
                                }}
                                className="h-5 w-5 rounded-full flex items-center justify-center"
                              >
                                <Check className="h-3 w-3" />
                              </motion.span>
                            ) : active ? (
                              <span
                                style={{
                                  borderColor: `${accent.hex}44`,
                                  borderTopColor: accent.hex,
                                }}
                                className="h-3.5 w-3.5 rounded-full border-2 animate-spin"
                              />
                            ) : (
                              <span className="h-1.5 w-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="h-14 flex items-center justify-center">
                    <AnimatePresence>
                      {launchStage >= 6 && (
                        <motion.button
                          type="button"
                          initial={{ opacity: 0, y: 10, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          whileHover={{ y: -2, scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          transition={{ duration: 0.32, ease: EASE_OUT_EXPO }}
                          onClick={handleLaunch}
                          className={`group h-12 px-8 rounded-xl text-white font-semibold text-sm sm:text-base flex items-center gap-2.5 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 ${accent.bgSolid} ${accent.glow}`}
                        >
                          <span>Launch adamx</span>
                          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                        </motion.button>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.section>
              )}
            </AnimatePresence>
          </div>
        </main>

        {/* Bottom Navigation Footer (Configuration Steps 1–7) */}
        <footer className="relative z-10 w-full max-w-5xl mx-auto px-6 sm:px-10 h-20 flex items-center justify-between gap-4 shrink-0">
          {step >= 1 && step <= TOTAL_CONFIG_STEPS ? (
            <>
              <button
                type="button"
                onClick={() => goToStep(step - 1)}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-50 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back</span>
              </button>

              <span className="hidden sm:inline text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                0{step} / 0{TOTAL_CONFIG_STEPS}
              </span>

              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                onClick={() => goToStep(step + 1)}
                className={`group inline-flex items-center gap-2 h-10 px-5 rounded-xl text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 ${accent.bgSolid} ${accent.glow}`}
              >
                <span>
                  {step === TOTAL_CONFIG_STEPS ? 'Finish Setup' : 'Continue'}
                </span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </motion.button>
            </>
          ) : (
            <div className="w-full text-center text-xs text-zinc-400 dark:text-zinc-500">
              {step === 0
                ? 'Private Proxy · Arcade · about:blank Stealth'
                : 'Settings can be changed anytime in Workspace Settings.'}
            </div>
          )}
        </footer>
      </motion.div>
    </MotionConfig>
  );
}
