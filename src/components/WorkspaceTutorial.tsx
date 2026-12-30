import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Code2,
  Compass,
  EyeOff,
  Gamepad2,
  GraduationCap,
  MessageSquare,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import type { WorkspaceView } from '../types';

export type TutorialStage = 'intro' | 'tour';

interface WorkspaceTutorialProps {
  open: boolean;
  initialStage?: TutorialStage;
  userDisplayName?: string;
  gamesCount: number;
  panicKey: string;
  reducedAnimations?: boolean;
  currentView: WorkspaceView;
  onNavigateView: (view: WorkspaceView) => void;
  onComplete: () => void;
  onSkip: () => void;
}

interface TourStep {
  id: string;
  title: string;
  eyebrow: string;
  summary: string;
  tip: string;
  shortcutLabel?: string;
  targetSelector: string;
  fallbackTargetSelector?: string;
  view?: WorkspaceView;
  icon: typeof Compass;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

const SPOTLIGHT_PAD = 6;
const CARD_WIDTH = 368;
const VIEWPORT_MARGIN = 16;

function formatPanicKey(panicKey: string): string {
  if (!panicKey || panicKey === '`') return '` (Backtick)';
  if (panicKey === 'Escape') return 'Esc';
  if (panicKey === '\\') return '\\ (Backslash)';
  return panicKey;
}

function findVisibleTarget(selector: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const nodes = document.querySelectorAll<HTMLElement>(selector);
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}

function measureElement(el: HTMLElement | null): TargetRect | null {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    top: Math.round(rect.top),
    left: Math.round(rect.left),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    right: Math.round(rect.right),
    bottom: Math.round(rect.bottom),
  };
}

export function WorkspaceTutorial({
  open,
  initialStage = 'intro',
  userDisplayName,
  gamesCount,
  panicKey,
  reducedAnimations = false,
  currentView,
  onNavigateView,
  onComplete,
  onSkip,
}: WorkspaceTutorialProps) {
  const [stage, setStage] = useState<TutorialStage>(initialStage);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [cardHeight, setCardHeight] = useState(290);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const initialViewRef = useRef<WorkspaceView>(currentView);
  const didNavigateDuringTourRef = useRef(false);
  const rafMeasureRef = useRef<number | null>(null);

  const panicKeyLabel = useMemo(() => formatPanicKey(panicKey), [panicKey]);
  const firstName = useMemo(() => {
    const trimmed = (userDisplayName || '').trim();
    if (!trimmed) return '';
    return trimmed.split(/\s+/)[0].slice(0, 24);
  }, [userDisplayName]);

  const steps = useMemo<TourStep[]>(
    () => [
      {
        id: 'browser',
        eyebrow: 'Browsing',
        title: 'Private Multi-Tab Browser',
        summary:
          'Open multiple proxied tabs, switch search engines on the fly, and star pages directly into your sidebar bookmarks.',
        tip: 'Star any page in the address bar to keep it pinned in your sidebar for one-click access.',
        shortcutLabel: 'Multi-tab proxy',
        targetSelector: '[data-tour="nav-browser"]',
        view: 'browser',
        icon: Compass,
      },
      {
        id: 'proxys',
        eyebrow: 'W3Schools Scripts',
        title: 'Proxys Script Hub',
        summary:
          'Grab announced HTML and JavaScript proxy scripts ready to copy and paste straight into the W3Schools Tryit Editor.',
        tip: 'Click Copy for W3Schools, open the Tryit Editor, paste with Ctrl+V, and hit Run.',
        shortcutLabel: 'Copy & paste scripts',
        targetSelector: '[data-tour="nav-proxys"]',
        view: 'proxys',
        icon: Code2,
      },
      {
        id: 'games',
        eyebrow: 'Arcade',
        title: 'Games Library',
        summary: `Explore ${gamesCount > 0 ? `${gamesCount}+` : 'the full catalog of'} playable games, pin favorites, track your playtime, and switch into full theater mode.`,
        tip: 'Missing a favorite? Use the Request a Game button inside Games to suggest or upvote titles.',
        shortcutLabel: `${gamesCount > 0 ? `${gamesCount}+` : 'All'} titles`,
        targetSelector: '[data-tour="nav-games"]',
        view: 'games',
        icon: Gamepad2,
      },
      {
        id: 'soundboard',
        eyebrow: 'Audio & Tools',
        title: 'Soundboard & Web Apps',
        summary:
          'Trigger instant sound pads or built-in Text-to-Speech in Soundboard, and launch curated shortcuts from Apps.',
        tip: 'Need instant quiet? Use Stop All inside Soundboard or run "Stop All Soundboard Audio" in ⌘K.',
        shortcutLabel: 'Audio pads + TTS',
        targetSelector: '[data-tour="nav-soundboard"]',
        view: 'soundboard',
        icon: Volume2,
      },
      {
        id: 'community',
        eyebrow: 'Community',
        title: 'Chat, Polls & Support',
        summary:
          'Talk live in Public Chat channels, vote in Live Polls, read release announcements in Updates, or message staff in Support.',
        tip: 'Unread chat activity surfaces automatically when channels wake up so you never miss a conversation.',
        shortcutLabel: 'Real-time channels',
        targetSelector: '[data-tour="nav-chat"]',
        view: 'chat',
        icon: MessageSquare,
      },
      {
        id: 'command-palette',
        eyebrow: 'Fast Navigation',
        title: 'Quick Command Palette',
        summary:
          'Jump to any section, launch any game, open a URL, toggle dark mode, or switch cursor styles from a single search bar.',
        tip: 'Press Ctrl+K (or ⌘K on Mac) from anywhere in adamx to open Quick Command instantly.',
        shortcutLabel: 'Ctrl+K / ⌘K',
        targetSelector: '[data-tour="command-palette"]',
        icon: Search,
      },
      {
        id: 'tools-disguise',
        eyebrow: 'Utilities & Stealth',
        title: 'Study Tools & Instant Disguise',
        summary:
          'Use Quick Notes, the Pomodoro Focus Timer, and Keyboard Shortcuts right in the sidebar—or hit Disguise anytime to switch screens instantly.',
        tip: `Press ${panicKeyLabel} anytime for Study Disguise. You can replay this tour anytime in Settings.`,
        shortcutLabel: `Disguise: ${panicKey === '`' ? '`' : panicKey}`,
        targetSelector: '[data-tour="panic-disguise"]',
        fallbackTargetSelector: '[data-tour="quick-tools"]',
        icon: EyeOff,
      },
    ],
    [gamesCount, panicKey, panicKeyLabel]
  );

  // Reset stage & remember starting view whenever tutorial opens
  useEffect(() => {
    if (!open) return;
    setStage(initialStage);
    setStepIndex(0);
    initialViewRef.current = currentView;
    didNavigateDuringTourRef.current = false;
  }, [open, initialStage]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeStep = steps[stepIndex] ?? steps[0];
  const isLastStep = stepIndex === steps.length - 1;

  // Live-navigate workspace view as user moves through tour stops
  useEffect(() => {
    if (!open || stage !== 'tour') return;
    if (activeStep.view) {
      didNavigateDuringTourRef.current = true;
      onNavigateView(activeStep.view);
    }
  }, [open, stage, activeStep.id, activeStep.view, onNavigateView]);

  // Measure card height so floating position never overflows short screens
  useLayoutEffect(() => {
    if (!open || stage !== 'tour' || !cardRef.current) return;
    const el = cardRef.current;
    const updateHeight = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 0) setCardHeight(h);
    };
    updateHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, stage, stepIndex]);

  // Measure & track active spotlight target with zero layout thrashing (rAF + ResizeObserver)
  useEffect(() => {
    if (!open || stage !== 'tour') {
      setTargetRect(null);
      return;
    }

    const resolveTarget = () =>
      findVisibleTarget(activeStep.targetSelector) ||
      (activeStep.fallbackTargetSelector
        ? findVisibleTarget(activeStep.fallbackTargetSelector)
        : null);

    const targetEl = resolveTarget();
    if (targetEl) {
      try {
        targetEl.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      } catch {
        targetEl.scrollIntoView({ block: 'nearest' });
      }
    }

    const syncRect = () => {
      const el = resolveTarget();
      const next = measureElement(el);
      setTargetRect((prev) => {
        if (!prev && !next) return prev;
        if (
          prev &&
          next &&
          prev.top === next.top &&
          prev.left === next.left &&
          prev.width === next.width &&
          prev.height === next.height
        ) {
          return prev;
        }
        return next;
      });
      setViewport((prev) => {
        const w = window.innerWidth;
        const h = window.innerHeight;
        return prev.width === w && prev.height === h ? prev : { width: w, height: h };
      });
    };

    const scheduleSync = () => {
      if (rafMeasureRef.current !== null) return;
      rafMeasureRef.current = window.requestAnimationFrame(() => {
        rafMeasureRef.current = null;
        syncRect();
      });
    };

    syncRect();
    // Follow-up frame catches any post-view-switch layout settle
    const followUpRaf = window.requestAnimationFrame(syncRect);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleSync);
      if (targetEl) ro.observe(targetEl);
      ro.observe(document.body);
    }

    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('scroll', scheduleSync, { capture: true, passive: true });

    return () => {
      window.cancelAnimationFrame(followUpRaf);
      if (rafMeasureRef.current !== null) {
        window.cancelAnimationFrame(rafMeasureRef.current);
        rafMeasureRef.current = null;
      }
      if (ro) ro.disconnect();
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync, true);
    };
  }, [open, stage, activeStep.targetSelector, activeStep.fallbackTargetSelector]);

  const handleFinish = useCallback(() => {
    if (didNavigateDuringTourRef.current && initialViewRef.current) {
      onNavigateView(initialViewRef.current);
    }
    onComplete();
  }, [onComplete, onNavigateView]);

  const handleSkipAll = useCallback(() => {
    if (didNavigateDuringTourRef.current && initialViewRef.current) {
      onNavigateView(initialViewRef.current);
    }
    onSkip();
  }, [onNavigateView, onSkip]);

  const handleStartTour = useCallback(() => {
    setStepIndex(0);
    setStage('tour');
  }, []);

  const handleNext = useCallback(() => {
    if (stepIndex >= steps.length - 1) {
      handleFinish();
      return;
    }
    setStepIndex((i) => Math.min(steps.length - 1, i + 1));
  }, [handleFinish, stepIndex, steps.length]);

  const handlePrev = useCallback(() => {
    setStepIndex((i) => Math.max(0, i - 1));
  }, []);

  // Keyboard navigation (Enter / Arrows / Escape)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleSkipAll();
        return;
      }
      if (stage === 'intro') {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleStartTour();
        }
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, stage, handleNext, handlePrev, handleSkipAll, handleStartTour]);

  // Compute collision-free desktop card placement beside the spotlighted sidebar item
  const floatingLayout = useMemo(() => {
    if (
      stage !== 'tour' ||
      !targetRect ||
      viewport.width < 768 ||
      targetRect.right + CARD_WIDTH + 34 > viewport.width
    ) {
      return {
        dockedBesideTarget: false,
        left: 0,
        top: 0,
        arrowOffsetY: 28,
      };
    }

    const left = Math.min(
      viewport.width - CARD_WIDTH - VIEWPORT_MARGIN,
      targetRect.right + SPOTLIGHT_PAD + 16
    );
    const targetCenterY = targetRect.top + targetRect.height / 2;
    const idealTop = targetCenterY - Math.min(cardHeight * 0.36, 110);
    const maxTop = Math.max(VIEWPORT_MARGIN, viewport.height - cardHeight - VIEWPORT_MARGIN);
    const top = Math.max(VIEWPORT_MARGIN, Math.min(maxTop, Math.round(idealTop)));
    const arrowOffsetY = Math.max(24, Math.min(cardHeight - 28, Math.round(targetCenterY - top)));

    return {
      dockedBesideTarget: true,
      left,
      top,
      arrowOffsetY,
    };
  }, [stage, targetRect, viewport.width, viewport.height, cardHeight]);

  if (!open) return null;

  const cutoutX = targetRect ? Math.max(0, targetRect.left - SPOTLIGHT_PAD) : 0;
  const cutoutY = targetRect ? Math.max(0, targetRect.top - SPOTLIGHT_PAD) : 0;
  const cutoutW = targetRect ? targetRect.width + SPOTLIGHT_PAD * 2 : 0;
  const cutoutH = targetRect ? targetRect.height + SPOTLIGHT_PAD * 2 : 0;
  const StepIcon = activeStep.icon;

  return (
    <MotionConfig reducedMotion={reducedAnimations ? 'always' : 'user'}>
      <div
        className="fixed inset-0 z-[135]"
        role="dialog"
        aria-modal="true"
        aria-label={stage === 'intro' ? 'Workspace Tutorial Invitation' : `Tutorial Step ${stepIndex + 1} of ${steps.length}: ${activeStep.title}`}
      >
        {/* Stage 1: Clean Arrival Choice Card ("Start Tutorial" or "Skip Tutorial") */}
        {stage === 'intro' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 flex items-center justify-center p-4 sm:p-6 bg-zinc-950/70 backdrop-blur-[4px]"
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.985 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0D1017] border border-zinc-200/90 dark:border-white/[0.09] shadow-2xl shadow-black/25 dark:shadow-black/60 overflow-hidden"
            >
              {/* Header */}
              <div className="px-6 pt-6 pb-5 border-b border-zinc-200/80 dark:border-white/[0.07]">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400">
                      <GraduationCap className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                        <span>Workspace Ready</span>
                        <span aria-hidden="true">·</span>
                        <span>{steps.length} stops</span>
                        <span aria-hidden="true">·</span>
                        <span>~45 sec</span>
                      </div>
                      <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-zinc-950 dark:text-white truncate">
                        {firstName ? `Welcome to adamx, ${firstName}` : 'Welcome to adamx'}
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSkipAll}
                    aria-label="Skip tutorial"
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
                  Setup is complete. Want a fast interactive walkthrough of the workspace, or would you rather jump straight in?
                </p>
              </div>

              {/* Compact 2-Column Preview List (single-elevation, zero nested shadows) */}
              <div className="px-6 py-4 bg-[#F8F9FB] dark:bg-[#090C12]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                  {steps.map((step, idx) => {
                    const Icon = step.icon;
                    return (
                      <div key={step.id} className="flex items-center gap-2.5 min-w-0 py-0.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white dark:bg-[#131823] border border-zinc-200/80 dark:border-white/[0.08] text-emerald-600 dark:text-emerald-400">
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {idx + 1}. {step.title}
                          </div>
                          {step.shortcutLabel && (
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate font-mono tabular-nums">
                              {step.shortcutLabel}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Action Footer */}
              <div className="px-6 py-4 border-t border-zinc-200/80 dark:border-white/[0.07] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <button
                  type="button"
                  onClick={handleSkipAll}
                  className="adamx-btn inline-flex items-center justify-center px-4 py-2.5 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white bg-zinc-100 hover:bg-zinc-200/80 dark:bg-white/[0.05] dark:hover:bg-white/[0.09] transition-colors whitespace-nowrap"
                >
                  Skip Tutorial
                </button>

                <button
                  type="button"
                  onClick={handleStartTour}
                  autoFocus
                  className="adamx-btn inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm shadow-emerald-600/20 transition-colors whitespace-nowrap"
                >
                  <span>Start Tutorial</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* Stage 2: Live Spotlight Guided Tour */}
        {stage === 'tour' && (
          <>
            {/* Full-Viewport SVG Spotlight Mask (Zero layout reflow, crisp cutout) */}
            <svg
              aria-hidden="true"
              className="fixed inset-0 w-full h-full pointer-events-auto"
              width={viewport.width}
              height={viewport.height}
            >
              <defs>
                <mask id="adamx-tour-spotlight-mask">
                  <rect width="100%" height="100%" fill="white" />
                  {targetRect && (
                    <rect
                      x={cutoutX}
                      y={cutoutY}
                      width={cutoutW}
                      height={cutoutH}
                      rx={12}
                      ry={12}
                      fill="black"
                    />
                  )}
                </mask>
              </defs>
              <rect
                width="100%"
                height="100%"
                fill="rgba(6, 8, 12, 0.72)"
                mask="url(#adamx-tour-spotlight-mask)"
              />
            </svg>

            {/* Composited Spotlight Highlight Frame */}
            {targetRect && (
              <div
                aria-hidden="true"
                className="pointer-events-none fixed top-0 left-0 rounded-xl border-2 border-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.18)]"
                style={{
                  width: `${cutoutW}px`,
                  height: `${cutoutH}px`,
                  transform: `translate3d(${cutoutX}px, ${cutoutY}px, 0)`,
                  transition: reducedAnimations
                    ? 'none'
                    : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1), width 200ms cubic-bezier(0.16, 1, 0.3, 1), height 200ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              />
            )}

            {/* Floating Step Popover Card */}
            <div
              ref={cardRef}
              className={
                floatingLayout.dockedBesideTarget
                  ? 'fixed top-0 left-0 z-10'
                  : 'fixed inset-x-4 bottom-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-6 z-10 w-auto sm:w-[410px]'
              }
              style={
                floatingLayout.dockedBesideTarget
                  ? {
                      width: `${CARD_WIDTH}px`,
                      transform: `translate3d(${floatingLayout.left}px, ${floatingLayout.top}px, 0)`,
                      transition: reducedAnimations
                        ? 'none'
                        : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                    }
                  : undefined
              }
            >
              {/* Directional Pointer Arrow (desktop sidebar anchor) */}
              {floatingLayout.dockedBesideTarget && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-2 h-3.5 w-3.5 rotate-45 bg-white dark:bg-[#0D1017] border-l border-b border-zinc-200/90 dark:border-white/[0.11]"
                  style={{
                    top: `${floatingLayout.arrowOffsetY - 7}px`,
                    transition: reducedAnimations ? 'none' : 'top 200ms ease',
                  }}
                />
              )}

              <div className="relative rounded-2xl bg-white dark:bg-[#0D1017] border border-zinc-200/90 dark:border-white/[0.11] shadow-2xl shadow-black/25 dark:shadow-black/65 overflow-hidden">
                {/* Interactive Segmented Progress Bar */}
                <div className="px-5 pt-4 pb-3 border-b border-zinc-200/80 dark:border-white/[0.07]">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                      Step {stepIndex + 1} of {steps.length} · {activeStep.eyebrow}
                    </span>
                    <button
                      type="button"
                      onClick={handleSkipAll}
                      className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors whitespace-nowrap"
                    >
                      Skip Tutorial
                    </button>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Tutorial progress"
                    className="mt-2.5 grid gap-1.5"
                    style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
                  >
                    {steps.map((s, idx) => {
                      const active = idx === stepIndex;
                      const done = idx < stepIndex;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          aria-label={`Jump to step ${idx + 1}: ${s.title}`}
                          onClick={() => setStepIndex(idx)}
                          className="group py-1 focus-visible:outline-none"
                        >
                          <span
                            className={`block h-1 rounded-full transition-colors ${
                              active
                                ? 'bg-emerald-500'
                                : done
                                ? 'bg-emerald-500/45 group-hover:bg-emerald-500/70'
                                : 'bg-zinc-200 dark:bg-white/[0.1] group-hover:bg-zinc-300 dark:group-hover:bg-white/[0.2]'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Animated Step Body (compositor-only opacity + y) */}
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={activeStep.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="px-5 py-4"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400">
                        <StepIcon className="h-4 w-4" />
                      </span>
                      <h3 className="text-[15px] font-semibold tracking-tight text-zinc-950 dark:text-white leading-snug">
                        {activeStep.title}
                      </h3>
                    </div>

                    <p className="mt-2.5 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">
                      {activeStep.summary}
                    </p>

                    <div className="mt-3 pt-2.5 border-t border-zinc-200/70 dark:border-white/[0.06] text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                      <span className="font-semibold text-zinc-700 dark:text-zinc-200">Tip: </span>
                      {activeStep.tip}
                    </div>
                  </motion.div>
                </AnimatePresence>

                {/* Navigation Footer */}
                <div className="px-5 py-3.5 bg-[#F8F9FB] dark:bg-[#090C12] border-t border-zinc-200/80 dark:border-white/[0.07] flex items-center justify-between gap-2">
                  <span className="hidden sm:inline text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                    ← → keys · Esc skip
                  </span>

                  <div className="flex items-center gap-2 ml-auto">
                    {stepIndex > 0 && (
                      <button
                        type="button"
                        onClick={handlePrev}
                        className="adamx-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-zinc-700 dark:text-zinc-200 bg-white dark:bg-[#141822] border border-zinc-200/90 dark:border-white/[0.09] hover:border-zinc-300 dark:hover:border-white/[0.18] transition-colors whitespace-nowrap"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Back</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleNext}
                      className="adamx-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs shadow-emerald-600/20 transition-colors whitespace-nowrap"
                    >
                      {isLastStep ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Finish Tour</span>
                        </>
                      ) : (
                        <>
                          <span>Next</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </MotionConfig>
  );
}
