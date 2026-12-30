import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  Bookmark,
  Calculator,
  Clock,
  EyeOff,
  FileText,
  FlaskConical,
  Gamepad2,
  Globe,
  Grid2x2,
  Layers,
  Lock,
  MessageSquare,
  Search,
  Server,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AccentColorId,
  BookmarkItem,
  PanicDisguisePreset,
  ProxyEngineMode,
  SearchEngineOption,
  WorkspaceView,
} from '../../types';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const ACCENT_THEMES: Record<
  AccentColorId,
  {
    name: string;
    hex: string;
    lightHex: string;
    bgSolid: string;
    bgSoft: string;
    text: string;
    border: string;
    glow: string;
  }
> = {
  emerald: {
    name: 'Emerald',
    hex: '#10B981',
    lightHex: '#34D399',
    bgSolid: 'bg-emerald-600 hover:bg-emerald-500',
    bgSoft: 'bg-emerald-600/12',
    text: 'text-emerald-600 dark:text-emerald-400',
    border: 'border-emerald-500',
    glow: 'shadow-[0_14px_34px_-12px_rgba(16,185,129,0.6)]',
  },
  blue: {
    name: 'Ocean Blue',
    hex: '#3B82F6',
    lightHex: '#60A5FA',
    bgSolid: 'bg-blue-600 hover:bg-blue-500',
    bgSoft: 'bg-blue-600/12',
    text: 'text-blue-600 dark:text-blue-400',
    border: 'border-blue-500',
    glow: 'shadow-[0_14px_34px_-12px_rgba(59,130,246,0.6)]',
  },
  cyan: {
    name: 'Electric Cyan',
    hex: '#06B6D4',
    lightHex: '#22D3EE',
    bgSolid: 'bg-cyan-600 hover:bg-cyan-500',
    bgSoft: 'bg-cyan-600/12',
    text: 'text-cyan-600 dark:text-cyan-400',
    border: 'border-cyan-500',
    glow: 'shadow-[0_14px_34px_-12px_rgba(6,182,212,0.58)]',
  },
  amber: {
    name: 'Amber Gold',
    hex: '#F59E0B',
    lightHex: '#FBBF24',
    bgSolid: 'bg-amber-600 hover:bg-amber-500',
    bgSoft: 'bg-amber-500/12',
    text: 'text-amber-600 dark:text-amber-400',
    border: 'border-amber-500',
    glow: 'shadow-[0_14px_34px_-12px_rgba(245,158,11,0.55)]',
  },
  violet: {
    name: 'Violet',
    hex: '#8B5CF6',
    lightHex: '#A78BFA',
    bgSolid: 'bg-violet-600 hover:bg-violet-500',
    bgSoft: 'bg-violet-600/12',
    text: 'text-violet-600 dark:text-violet-400',
    border: 'border-violet-500',
    glow: 'shadow-[0_14px_34px_-12px_rgba(139,92,246,0.6)]',
  },
  rose: {
    name: 'Crimson Rose',
    hex: '#F43F5E',
    lightHex: '#FB7185',
    bgSolid: 'bg-rose-600 hover:bg-rose-500',
    bgSoft: 'bg-rose-600/12',
    text: 'text-rose-600 dark:text-rose-400',
    border: 'border-rose-500',
    glow: 'shadow-[0_14px_34px_-12px_rgba(244,63,94,0.6)]',
  },
};

// 1. Choreographed Geometric AdamX Emblem (Welcome & Launch Stages)
export function AdamxEmblemAnimation({
  size = 'lg',
  completed = false,
  accentColor = 'emerald',
}: {
  size?: 'md' | 'lg';
  completed?: boolean;
  accentColor?: AccentColorId;
}) {
  const dim = size === 'lg' ? 112 : 84;
  const accent = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.emerald;

  return (
    <div
      className="relative flex items-center justify-center select-none"
      style={{ width: dim + 48, height: dim + 48 }}
    >
      {/* Expanding subtle accent halo */}
      <motion.div
        initial={{ opacity: 0, scale: 0.7 }}
        animate={{
          opacity: completed ? [0.35, 0.65, 0.3] : [0.22, 0.38, 0.22],
          scale: completed ? [0.95, 1.18, 1.05] : [0.96, 1.06, 0.96],
        }}
        transition={{
          duration: completed ? 1.8 : 4.2,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
        style={{ backgroundColor: `${accent.hex}33` }}
        className="absolute inset-0 rounded-full blur-2xl"
      />

      {/* Precision rotating outer orbital ring */}
      <motion.svg
        width={dim + 36}
        height={dim + 36}
        viewBox="0 0 148 148"
        fill="none"
        className="absolute"
        initial={{ opacity: 0, rotate: -25 }}
        animate={{ opacity: 1, rotate: 335 }}
        transition={{
          opacity: { duration: 0.7, ease: EASE_OUT_EXPO },
          rotate: { duration: 28, repeat: Infinity, ease: 'linear' },
        }}
      >
        <circle
          cx="74"
          cy="74"
          r="69"
          stroke={accent.hex}
          strokeOpacity="0.22"
          strokeWidth="1"
          strokeDasharray="6 8"
        />
        <circle cx="74" cy="5" r="2.6" fill={accent.hex} />
      </motion.svg>

      {/* Main chamfered glass-obsidian emblem tile */}
      <motion.div
        initial={{ opacity: 0, scale: 0.82, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.75, ease: EASE_OUT_EXPO }}
        style={{
          width: dim,
          height: dim,
          borderColor: `${accent.hex}59`,
          boxShadow: `0 24px 60px -18px ${accent.hex}66`,
        }}
        className="relative flex items-center justify-center rounded-[26px] bg-zinc-950 dark:bg-[#0D1017] border overflow-hidden"
      >
        {/* Subtle internal diagonal light sheen */}
        <motion.div
          initial={{ x: '-140%' }}
          animate={{ x: '180%' }}
          transition={{
            duration: 1.4,
            delay: 0.65,
            ease: EASE_OUT_EXPO,
          }}
          className="pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/20 to-transparent"
        />

        {/* Animated SVG strokes forming the AdamX "A" + Checkmark morph */}
        <svg
          width={Math.round(dim * 0.56)}
          height={Math.round(dim * 0.56)}
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
        >
          {!completed ? (
            <>
              <motion.path
                d="M12 50L32 10L52 50"
                stroke={accent.hex}
                strokeWidth="5.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.85, delay: 0.15, ease: EASE_OUT_EXPO }}
              />
              <motion.path
                d="M20.5 36.5H43.5"
                stroke="#F4F4F5"
                strokeWidth="4.6"
                strokeLinecap="round"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.55, delay: 0.6, ease: EASE_OUT_EXPO }}
              />
              <motion.circle
                cx="32"
                cy="24.5"
                r="3.2"
                fill={accent.lightHex}
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{
                  type: 'spring',
                  stiffness: 380,
                  damping: 20,
                  delay: 0.85,
                }}
              />
            </>
          ) : (
            <motion.path
              d="M15 33.5L27 45.5L50 20.5"
              stroke={accent.lightHex}
              strokeWidth="5.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 0.6, ease: EASE_OUT_EXPO }}
            />
          )}
        </svg>
      </motion.div>
    </div>
  );
}

// 2. Live Interactive Theme Workspace Mockup (Step 1)
export function ThemeLivePreview({
  theme,
  accentColor = 'emerald',
}: {
  theme: 'dark' | 'light';
  accentColor?: AccentColorId;
}) {
  const isDark = theme === 'dark';
  const accent = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.emerald;

  return (
    <motion.div
      layout
      transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
      className={`w-full rounded-2xl border overflow-hidden transition-colors duration-300 ${
        isDark
          ? 'bg-[#0A0C10] border-zinc-800/90 text-zinc-100 shadow-[0_28px_70px_-24px_rgba(0,0,0,0.75)]'
          : 'bg-[#FAFAFA] border-zinc-200 text-zinc-900 shadow-[0_28px_70px_-24px_rgba(15,23,42,0.16)]'
      }`}
    >
      {/* Window Header */}
      <div
        className={`h-10 px-4 flex items-center justify-between border-b transition-colors duration-300 ${
          isDark
            ? 'bg-[#0D1017] border-zinc-800/80'
            : 'bg-[#F4F5F7] border-zinc-200'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-zinc-400/40" />
          <span className="h-2.5 w-2.5 rounded-full bg-zinc-400/40" />
          <span className="h-2.5 w-2.5 rounded-full bg-zinc-400/40" />
        </div>
        <div
          className={`h-5 px-3 rounded-md flex items-center gap-1.5 text-[11px] font-mono transition-colors duration-300 ${
            isDark
              ? 'bg-[#11141B] text-zinc-400 border border-zinc-800'
              : 'bg-white text-zinc-500 border border-zinc-200'
          }`}
        >
          <Lock className="h-2.5 w-2.5" style={{ color: accent.hex }} />
          <span>about:blank</span>
        </div>
        <span className="text-[10px] font-mono" style={{ color: accent.hex }}>
          {isDark ? 'Obsidian' : 'Light'}
        </span>
      </div>

      {/* Mini Sidebar + Main Canvas */}
      <div className="grid grid-cols-[126px_1fr] min-h-[280px]">
        <div
          className={`p-3 border-r flex flex-col justify-between transition-colors duration-300 ${
            isDark
              ? 'bg-[#0D1017] border-zinc-800/80'
              : 'bg-[#F4F5F7] border-zinc-200'
          }`}
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <span
                style={{ backgroundColor: accent.hex }}
                className="h-5 w-5 rounded-md text-white text-[10px] font-display font-bold flex items-center justify-center"
              >
                A
              </span>
              <span className="font-display text-xs font-bold tracking-tight">
                adamx
              </span>
            </div>

            <div className="space-y-1">
              {[
                { label: 'Browser', active: true, icon: Globe },
                { label: 'Games', active: false, icon: Gamepad2 },
                { label: 'Apps', active: false, icon: Grid2x2 },
                { label: 'Chat', active: false, icon: MessageSquare },
                { label: 'Polls', active: false, icon: BarChart3 },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    style={
                      item.active
                        ? {
                            backgroundColor: `${accent.hex}22`,
                            color: accent.hex,
                          }
                        : undefined
                    }
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors duration-300 ${
                      item.active
                        ? ''
                        : isDark
                          ? 'text-zinc-400'
                          : 'text-zinc-600'
                    }`}
                  >
                    <Icon className="h-3 w-3 shrink-0" />
                    <span>{item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            className={`px-2 py-1.5 rounded-lg text-[10px] font-mono border transition-colors duration-300 ${
              isDark
                ? 'bg-[#11141B] border-zinc-800 text-zinc-400'
                : 'bg-white border-zinc-200 text-zinc-500'
            }`}
          >
            Panic: `
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="font-display text-sm font-bold tracking-tight">
                Private Browser
              </div>
              <div
                className={`text-[11px] ${
                  isDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                Fast proxied browsing and built-in arcade.
              </div>
            </div>

            <div
              className={`h-9 px-3 rounded-xl border flex items-center gap-2 text-xs transition-colors duration-300 ${
                isDark
                  ? 'bg-[#11141B] border-zinc-800 text-zinc-400'
                  : 'bg-white border-zinc-200 text-zinc-500'
              }`}
            >
              <Search
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: accent.hex }}
              />
              <span className="truncate">Search privately or enter a URL...</span>
            </div>

            <div className="grid grid-cols-3 gap-2.5 pt-1">
              {[
                { name: 'Wikipedia', sub: 'Reference' },
                { name: 'Arcade', sub: 'Instant Play' },
                { name: 'Live Polls', sub: 'Community' },
              ].map((card, i) => (
                <motion.div
                  key={card.name}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.08 * i, duration: 0.35 }}
                  className={`p-2.5 rounded-xl border transition-colors duration-300 ${
                    isDark
                      ? 'bg-[#11141B] border-zinc-800/80'
                      : 'bg-white border-zinc-200'
                  }`}
                >
                  <div className="text-[11px] font-semibold truncate">
                    {card.name}
                  </div>
                  <div
                    className={`text-[10px] mt-0.5 truncate ${
                      isDark ? 'text-zinc-500' : 'text-zinc-400'
                    }`}
                  >
                    {card.sub}
                  </div>
                </motion.div>
              ))}
            </div>
          </div>

          <div
            className={`pt-4 mt-4 border-t flex items-center justify-between text-[11px] ${
              isDark
                ? 'border-zinc-800/80 text-zinc-500'
                : 'border-zinc-200 text-zinc-500'
            }`}
          >
            <span>Live preview synced</span>
            <span className="font-medium" style={{ color: accent.hex }}>
              {isDark ? 'Low-glare Obsidian' : 'High-clarity Daylight'}
            </span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// 3. about:blank Stealth & Instant Panic Disguise Lab (Step 2)
export function StealthLivePreview({
  disguisePreset,
  panicKey,
  panicEnabled,
  autoPanicOnBlur,
  panicPreviewActive,
  accentColor = 'emerald',
  onTestPanic,
}: {
  disguisePreset: PanicDisguisePreset;
  panicKey: string;
  panicEnabled: boolean;
  autoPanicOnBlur: boolean;
  panicPreviewActive: boolean;
  accentColor?: AccentColorId;
  onTestPanic: () => void;
}) {
  const accent = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.emerald;
  const keyDisplay =
    panicKey === 'Escape' ? 'Esc' : panicKey === '`' ? '`' : panicKey;

  return (
    <div className="w-full space-y-4">
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#11141B] overflow-hidden shadow-[0_24px_60px_-24px_rgba(0,0,0,0.25)]">
        {/* Authentic about:blank Browser Chrome (tab icon never changes!) */}
        <div className="px-3 pt-2.5 bg-zinc-100 dark:bg-[#0B0E14] border-b border-zinc-200 dark:border-zinc-800/80 flex items-end gap-2">
          <div className="flex items-center gap-1.5 pb-2.5 pr-2">
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
          </div>

          <div className="min-w-0 max-w-[205px] flex-1 bg-white dark:bg-[#11141B] rounded-t-xl border-x border-t border-zinc-200 dark:border-zinc-800 px-3 py-2 flex items-center gap-2">
            <Globe className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
            <span className="text-xs font-mono text-zinc-700 dark:text-zinc-300 truncate">
              about:blank
            </span>
          </div>

          <div className="hidden sm:flex items-center px-2.5 py-2 text-[11px] text-zinc-400 dark:text-zinc-500">
            Tab icon stays blank
          </div>
        </div>

        {/* Viewport: Live about:blank State vs Instant Study Disguise */}
        <div className="relative h-[228px] overflow-hidden">
          <AnimatePresence mode="wait">
            {panicPreviewActive ? (
              <motion.div
                key={`disguise-${disguisePreset}`}
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.15, ease: EASE_OUT_EXPO }}
                className="absolute inset-0 p-5 bg-white text-slate-900 flex flex-col justify-between"
              >
                {disguisePreset === 'math' && (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                      <div className="flex items-center gap-2">
                        <Calculator className="h-4 w-4 text-emerald-700" />
                        <span className="font-display text-xs font-semibold">
                          MathNotes Studio — Linear Algebra
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">
                        Active
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 my-auto">
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 font-mono text-[11px] text-slate-700 space-y-1">
                        <div>det(A - λI) = 0</div>
                        <div className="text-slate-500">λ₁ = 4, λ₂ = -1</div>
                      </div>
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 font-mono text-[11px] text-slate-700 flex flex-col justify-between">
                        <span className="text-slate-400">sqrt(144) + 3^2</span>
                        <span className="text-right font-semibold text-slate-900">
                          = 21
                        </span>
                      </div>
                    </div>
                  </>
                )}

                {disguisePreset === 'docs' && (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-blue-600" />
                        <span className="font-display text-xs font-semibold">
                          Industrial Revolution — Essay Draft
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">
                        Saved
                      </span>
                    </div>
                    <div className="my-auto rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-[11px] leading-relaxed text-slate-600 space-y-1.5">
                      <div className="font-semibold text-slate-800">
                        Primary Source Analysis
                      </div>
                      <p className="line-clamp-3">
                        Between 1760 and 1840, mechanized textile production and
                        steam power reshaped regional labor patterns across
                        Britain and Western Europe...
                      </p>
                    </div>
                  </>
                )}

                {disguisePreset === 'study' && (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                      <div className="flex items-center gap-2">
                        <BookOpen className="h-4 w-4 text-emerald-700" />
                        <span className="font-display text-xs font-semibold">
                          BioReview Notes — Unit 3
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">
                        Study Sheet
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 my-auto">
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                        <div className="text-[11px] font-semibold text-slate-800">
                          Mitochondrial Matrix
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Krebs cycle generates NADH &amp; FADH₂
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                        <div className="text-[11px] font-semibold text-slate-800">
                          Okazaki Fragments
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Lagging strand 5′ → 3′ synthesis
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {disguisePreset === 'chemistry' && (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                      <div className="flex items-center gap-2">
                        <FlaskConical className="h-4 w-4 text-teal-700" />
                        <span className="font-display text-xs font-semibold">
                          ChemLab Notes — Stoichiometry
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">
                        CHEM 101
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 my-auto">
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 font-mono text-[11px] text-slate-700 space-y-1">
                        <div>CH₃COOH + NaOH</div>
                        <div className="text-slate-500">60.052 g/mol</div>
                      </div>
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 font-mono text-[11px] text-slate-700 flex flex-col justify-between">
                        <span className="text-slate-400">M = n / V</span>
                        <span className="text-right font-semibold text-teal-800">
                          0.0836 M
                        </span>
                      </div>
                    </div>
                  </>
                )}

                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-emerald-700 font-medium">
                    Tabs stay open underneath · Press {keyDisplay} to return
                  </span>
                  <button
                    type="button"
                    onClick={onTestPanic}
                    className="text-slate-500 hover:text-slate-800 underline"
                  >
                    Exit test
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="normal-about-blank"
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.15, ease: EASE_OUT_EXPO }}
                className="absolute inset-0 p-5 flex flex-col justify-between"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Built for about:blank containers
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                      Because about:blank keeps the browser tab neutral, your
                      viewport disguise flips the entire screen in under 150ms.
                    </div>
                  </div>
                  <ShieldCheck
                    className="h-5 w-5 shrink-0"
                    style={{ color: accent.hex }}
                  />
                </div>

                {/* Interactive Keycap Tester */}
                <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 p-4 flex items-center justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Test Your Disguise Live
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {panicEnabled
                        ? `Press "${keyDisplay}" or click the keycap to preview.`
                        : 'Enable the panic hotkey to test instant disguise.'}
                    </div>
                  </div>

                  <motion.button
                    type="button"
                    disabled={!panicEnabled}
                    whileHover={panicEnabled ? { y: -1 } : undefined}
                    whileTap={panicEnabled ? { y: 2, scale: 0.96 } : undefined}
                    onClick={onTestPanic}
                    className="h-11 min-w-[60px] px-3.5 rounded-xl font-mono text-sm font-semibold bg-white dark:bg-[#171B24] border border-zinc-300 dark:border-zinc-700 border-b-[3px] text-zinc-900 dark:text-zinc-50 shadow-sm disabled:opacity-40 transition-colors shrink-0 flex items-center justify-center gap-1.5"
                  >
                    <EyeOff
                      className="h-3.5 w-3.5"
                      style={{ color: accent.hex }}
                    />
                    <span>{keyDisplay}</span>
                  </motion.button>
                </div>

                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
                  <span>
                    Selected screen:{' '}
                    <strong className="font-medium text-zinc-800 dark:text-zinc-200">
                      {disguisePreset === 'math'
                        ? 'MathNotes Studio'
                        : disguisePreset === 'docs'
                          ? 'Class Essay Draft'
                          : 'BioReview Study Sheet'}
                    </strong>
                  </span>
                  {autoPanicOnBlur && (
                    <span className="font-mono" style={{ color: accent.hex }}>
                      Auto-cover ON
                    </span>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

// 4. Accent & Motion Live Sandbox Preview (NEW Step 3)
export function AccentMotionLivePreview({
  accentColor,
  reducedAnimations,
}: {
  accentColor: AccentColorId;
  reducedAnimations: boolean;
}) {
  const accent = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.emerald;
  const [pulseCount, setPulseCount] = useState(0);

  return (
    <div className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#11141B] p-6 space-y-5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.25)]">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Interactive Accent &amp; Motion Feel
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            {accent.name} · {reducedAnimations ? 'Snappy minimal motion' : 'Full spring choreography'}
          </div>
        </div>
        <span
          style={{ backgroundColor: accent.hex }}
          className="h-4 w-4 rounded-full shrink-0"
        />
      </div>

      {/* Live Animated Accent Ribbon */}
      <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 p-4 space-y-3.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-zinc-700 dark:text-zinc-300">
            Spring Response Curve
          </span>
          <span className="font-mono tabular-nums" style={{ color: accent.hex }}>
            {reducedAnimations ? '80ms linear' : '320 / 28 spring'}
          </span>
        </div>

        <div className="h-2.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
          <motion.div
            key={`${accentColor}-${pulseCount}-${reducedAnimations}`}
            initial={{ scaleX: 0.18 }}
            animate={{ scaleX: 1 }}
            transition={
              reducedAnimations
                ? { duration: 0.12 }
                : { type: 'spring', stiffness: 260, damping: 22 }
            }
            style={{
              transformOrigin: 'left',
              backgroundColor: accent.hex,
            }}
            className="h-full w-full rounded-full"
          />
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1">
          {['Primary CTA', 'Active Tab', 'Focus Ring'].map((label, idx) => (
            <motion.div
              key={`${label}-${pulseCount}`}
              initial={reducedAnimations ? false : { y: 6, opacity: 0.6 }}
              animate={{ y: 0, opacity: 1 }}
              transition={
                reducedAnimations
                  ? { duration: 0.08 }
                  : {
                      type: 'spring',
                      stiffness: 340,
                      damping: 22,
                      delay: idx * 0.05,
                    }
              }
              style={
                idx === 0
                  ? { backgroundColor: accent.hex, color: '#fff', borderColor: accent.hex }
                  : idx === 1
                    ? { backgroundColor: `${accent.hex}18`, color: accent.hex, borderColor: `${accent.hex}55` }
                    : { borderColor: accent.hex }
              }
              className="h-9 rounded-lg border flex items-center justify-center text-[11px] font-semibold text-zinc-800 dark:text-zinc-100"
            >
              {label}
            </motion.div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          Tap to feel the motion curve live
        </span>
        <motion.button
          type="button"
          whileHover={reducedAnimations ? undefined : { y: -1, scale: 1.02 }}
          whileTap={{ scale: 0.96 }}
          onClick={() => setPulseCount((c) => c + 1)}
          style={{ backgroundColor: accent.hex }}
          className="px-3.5 py-2 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0"
        >
          Replay Motion
        </motion.button>
      </div>
    </div>
  );
}

// 5. Live Search & Proxy Engine Routing Visualizer (Step 4)
export function EngineLivePreview({
  engine,
  proxyMode,
  accentColor = 'emerald',
}: {
  engine: SearchEngineOption;
  proxyMode: ProxyEngineMode;
  accentColor?: AccentColorId;
}) {
  const isSw = proxyMode === 'service-worker';
  const accent = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.emerald;

  return (
    <div className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#11141B] p-6 space-y-6 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.25)]">
      <div className="space-y-2">
        <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          Omnibox Search Preview
        </div>
        <div className="h-11 px-3.5 rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Search
              className="h-4 w-4 shrink-0"
              style={{ color: accent.hex }}
            />
            <AnimatePresence mode="wait">
              <motion.span
                key={engine.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                className="text-sm text-zinc-800 dark:text-zinc-100 truncate"
              >
                Search with <strong className="font-semibold">{engine.name}</strong>
              </motion.span>
            </AnimatePresence>
          </div>
          <span className="text-[11px] font-mono text-zinc-400 shrink-0">
            Enter ↵
          </span>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-zinc-500 dark:text-zinc-400">
            Active Routing Path
          </span>
          <span className="font-mono" style={{ color: accent.hex }}>
            {isSw ? 'Service Worker Layer' : 'Direct Server Relay'}
          </span>
        </div>

        <div className="relative rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 p-5">
          <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-2">
            <div className="flex flex-col items-center text-center gap-1.5">
              <div className="h-10 w-10 rounded-xl bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200">
                <Globe className="h-4 w-4" />
              </div>
              <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                Your Tab
              </span>
            </div>

            <div className="relative w-10 sm:w-14 h-0.5 bg-zinc-200 dark:bg-zinc-800 overflow-hidden rounded-full">
              <motion.div
                key={`flow1-${proxyMode}-${accentColor}`}
                initial={{ x: '-100%' }}
                animate={{ x: '220%' }}
                transition={{
                  duration: isSw ? 1.15 : 1.55,
                  repeat: Infinity,
                  ease: 'linear',
                }}
                style={{ backgroundColor: accent.hex }}
                className="h-full w-1/2 rounded-full"
              />
            </div>

            <motion.div
              key={proxyMode}
              initial={{ scale: 0.92, opacity: 0.7 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24 }}
              className="flex flex-col items-center text-center gap-1.5"
            >
              <div
                style={{
                  backgroundColor: `${accent.hex}1F`,
                  borderColor: `${accent.hex}75`,
                  color: accent.hex,
                }}
                className="h-11 w-11 rounded-xl border flex items-center justify-center"
              >
                {isSw ? (
                  <Layers className="h-5 w-5" />
                ) : (
                  <Server className="h-5 w-5" />
                )}
              </div>
              <span
                className="text-[11px] font-semibold"
                style={{ color: accent.hex }}
              >
                {isSw ? 'Worker' : 'Server'}
              </span>
            </motion.div>

            <div className="relative w-10 sm:w-14 h-0.5 bg-zinc-200 dark:bg-zinc-800 overflow-hidden rounded-full">
              <motion.div
                key={`flow2-${proxyMode}-${accentColor}`}
                initial={{ x: '-100%' }}
                animate={{ x: '220%' }}
                transition={{
                  duration: isSw ? 1.15 : 1.55,
                  delay: 0.45,
                  repeat: Infinity,
                  ease: 'linear',
                }}
                style={{ backgroundColor: accent.hex }}
                className="h-full w-1/2 rounded-full"
              />
            </div>

            <div className="flex flex-col items-center text-center gap-1.5">
              <div className="h-10 w-10 rounded-xl bg-white dark:bg-[#141821] border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200">
                <Sparkles
                  className="h-4 w-4"
                  style={{ color: accent.hex }}
                />
              </div>
              <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                Any Site
              </span>
            </div>
          </div>
        </div>
      </div>

      <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
        {isSw
          ? 'Intercepts dynamic scripts, Web Workers, and streaming media smoothly inside modern web apps.'
          : 'Rewrites requests cleanly through the adamx server — ideal if your browser restricts Service Workers.'}
      </p>
    </div>
  );
}

// 6. Quick Bookmarks Dock Live Preview (NEW Step 5)
export function BookmarksLivePreview({
  selectedBookmarks,
  accentColor = 'emerald',
}: {
  selectedBookmarks: BookmarkItem[];
  accentColor?: AccentColorId;
}) {
  const accent = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.emerald;

  return (
    <div className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#11141B] overflow-hidden shadow-[0_24px_60px_-24px_rgba(0,0,0,0.25)]">
      <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
          <Bookmark className="h-3.5 w-3.5" style={{ color: accent.hex }} />
          <span>New Tab Quick-Launch Dock</span>
        </div>
        <span
          className="text-xs font-mono tabular-nums"
          style={{ color: accent.hex }}
        >
          {selectedBookmarks.length} pinned
        </span>
      </div>

      <div className="p-5 min-h-[250px] flex flex-col justify-center">
        {selectedBookmarks.length === 0 ? (
          <div className="text-center py-8 space-y-1.5">
            <div className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Clean minimal New Tab
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              No bookmarks pinned — your start page stays distraction-free.
            </div>
          </div>
        ) : (
          <motion.div
            layout
            className="grid grid-cols-2 sm:grid-cols-3 gap-2.5"
          >
            <AnimatePresence mode="popLayout">
              {selectedBookmarks.slice(0, 9).map((bm) => (
                <motion.div
                  layout
                  key={bm.id}
                  initial={{ opacity: 0, scale: 0.88 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.88 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                  className="p-3 rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 space-y-1"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      style={{ backgroundColor: `${accent.hex}22`, color: accent.hex }}
                      className="h-5 w-5 rounded-md text-[10px] font-display font-bold flex items-center justify-center shrink-0"
                    >
                      {bm.title.charAt(0).toUpperCase()}
                    </span>
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {bm.title}
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                    {bm.category}
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </motion.div>
        )}
      </div>
    </div>
  );
}

// 7. Privacy & Local History Vault Preview (NEW Step 6)
export function PrivacyLivePreview({
  saveHistory,
  clearOnLoad,
  accentColor = 'emerald',
}: {
  saveHistory: boolean;
  clearOnLoad: boolean;
  accentColor?: AccentColorId;
}) {
  const accent = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.emerald;
  const zeroTrace = !saveHistory;

  return (
    <div className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#11141B] overflow-hidden shadow-[0_24px_60px_-24px_rgba(0,0,0,0.25)]">
      <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
          <Shield className="h-3.5 w-3.5" style={{ color: accent.hex }} />
          <span>Local History Vault</span>
        </div>
        <span className="text-xs font-mono" style={{ color: accent.hex }}>
          {zeroTrace
            ? 'Zero-Trace'
            : clearOnLoad
              ? 'Session Only'
              : 'Saved Locally'}
        </span>
      </div>

      <div className="p-6 min-h-[250px] flex flex-col justify-between gap-4">
        <AnimatePresence mode="wait">
          {zeroTrace ? (
            <motion.div
              key="zero-trace"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
              className="my-auto py-4 text-center flex flex-col items-center space-y-3"
            >
              <motion.div
                initial={{ rotate: -10, scale: 0.9 }}
                animate={{ rotate: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 320, damping: 22 }}
                style={{
                  backgroundColor: `${accent.hex}18`,
                  borderColor: `${accent.hex}55`,
                  color: accent.hex,
                }}
                className="h-14 w-14 rounded-2xl border flex items-center justify-center"
              >
                <ShieldCheck className="h-7 w-7" />
              </motion.div>
              <div className="space-y-1">
                <div className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  Zero-Trace Browsing Active
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto leading-relaxed">
                  Visited sites will never be saved to your adamx history tab or
                  device storage.
                </p>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="recording"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
              className="space-y-2.5"
            >
              {[
                { site: 'wikipedia.org', time: 'Just now' },
                { site: 'github.com/trending', time: '2m ago' },
                { site: 'developer.mozilla.org', time: '8m ago' },
              ].map((entry, idx) => (
                <motion.div
                  key={entry.site}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.05, duration: 0.22 }}
                  className="px-3.5 py-2.5 rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Clock className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                    <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                      {entry.site}
                    </span>
                  </div>
                  <span className="text-[11px] text-zinc-400 shrink-0">
                    {entry.time}
                  </span>
                </motion.div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between text-xs">
          <span className="text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
            <Trash2 className="h-3.5 w-3.5" />
            <span>Auto-wipe on next load</span>
          </span>
          <span
            className="font-mono font-medium"
            style={{ color: clearOnLoad ? accent.hex : undefined }}
          >
            {clearOnLoad ? 'Enabled' : 'Off'}
          </span>
        </div>
      </div>
    </div>
  );
}

// 8. Launchpad Destination Live Preview (Step 7)
export function LaunchpadLivePreview({
  startView,
  gamesCount,
  accentColor = 'emerald',
}: {
  startView: WorkspaceView;
  gamesCount: number;
  accentColor?: AccentColorId;
}) {
  const accent = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.emerald;

  return (
    <div className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#11141B] overflow-hidden shadow-[0_24px_60px_-24px_rgba(0,0,0,0.25)]">
      <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          Opening View
        </span>
        <span
          className="text-xs font-mono capitalize"
          style={{ color: accent.hex }}
        >
          {startView}
        </span>
      </div>

      <div className="p-6 min-h-[248px] flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {startView === 'browser' && (
            <motion.div
              key="browser"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
              className="space-y-4"
            >
              <div className="h-10 px-3.5 rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 flex items-center gap-2.5 text-xs text-zinc-400">
                <Search className="h-4 w-4" style={{ color: accent.hex }} />
                <span>Multi-tab private browser with instant bookmarks</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {['Bing Search', 'Wikipedia', 'GitHub'].map((site) => (
                  <div
                    key={site}
                    className="p-3 rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800"
                  >
                    <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-100 truncate">
                      {site}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Quick launch
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {startView === 'games' && (
            <motion.div
              key="games"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
              className="space-y-4"
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  Games Arcade
                </span>
                <span
                  className="text-xs font-mono tabular-nums"
                  style={{ color: accent.hex }}
                >
                  {gamesCount > 0 ? `${gamesCount} titles ready` : 'Full catalog ready'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {['Action', 'Sports', 'Strategy'].map((genre) => (
                  <div
                    key={genre}
                    style={{
                      backgroundImage: `linear-gradient(135deg, ${accent.hex}1A, transparent)`,
                    }}
                    className="h-24 rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 p-3 flex flex-col justify-between"
                  >
                    <Gamepad2
                      className="h-4 w-4"
                      style={{ color: accent.hex }}
                    />
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                      {genre}
                    </span>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {startView === 'apps' && (
            <motion.div
              key="apps"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
              className="grid grid-cols-2 gap-3"
            >
              {[
                { title: 'MDN Docs', cat: 'Developer' },
                { title: 'Wikipedia', cat: 'Reference' },
                { title: 'Hacker News', cat: 'Community' },
                { title: 'arXiv', cat: 'Study' },
              ].map((app) => (
                <div
                  key={app.title}
                  className="p-3 rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800"
                >
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {app.title}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">{app.cat}</div>
                </div>
              ))}
            </motion.div>
          )}

          {startView === 'chat' && (
            <motion.div
              key="chat"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
              className="space-y-3"
            >
              {[
                { name: 'Community Lobby', msg: 'Live real-time chat with members & staff.' },
                { name: 'Instant Sync', msg: 'Replies, reactions, and moderation in real time.' },
              ].map((row) => (
                <div
                  key={row.name}
                  className="p-3.5 rounded-xl bg-[#FAFAFA] dark:bg-[#0A0C10] border border-zinc-200 dark:border-zinc-800 space-y-1"
                >
                  <div
                    className="text-xs font-semibold"
                    style={{ color: accent.hex }}
                  >
                    {row.name}
                  </div>
                  <div className="text-xs text-zinc-600 dark:text-zinc-300">
                    {row.msg}
                  </div>
                </div>
              ))}
            </motion.div>
          )}

          {startView === 'polls' && (
            <motion.div
              key="polls"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
              className="space-y-3"
            >
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Do you like the new adamx?
              </div>
              {[
                { label: 'Yes', pct: 84 },
                { label: 'No', pct: 16 },
              ].map((opt) => (
                <div key={opt.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-200">
                      {opt.label}
                    </span>
                    <span className="font-mono tabular-nums text-zinc-500">
                      {opt.pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: opt.pct / 100 }}
                      transition={{ duration: 0.6, ease: EASE_OUT_EXPO }}
                      style={{
                        transformOrigin: 'left',
                        backgroundColor: accent.hex,
                      }}
                      className="h-full w-full rounded-full"
                    />
                  </div>
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
