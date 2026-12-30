import { useEffect, useState } from 'react';
import { Check, EyeOff, Gift, ShieldCheck, X } from 'lucide-react';
import { SLS_BADGE_IMAGE_URL } from '../lib/slsOwner';
import { SlsOwnerBadge } from './SlsOwnerBadge';

interface SlsOwnerWelcomeModalProps {
  open: boolean;
  initialStage?: 'wrapped' | 'opened';
  displayName: string;
  email: string;
  isPermanentOwner: boolean;
  isAdminPreview: boolean;
  badgeEquipped: boolean;
  onToggleBadge: () => void;
  onClose: () => void;
  onDeactivatePreview?: () => void;
}

export function SlsOwnerWelcomeModal({
  open,
  initialStage = 'wrapped',
  displayName,
  email,
  isPermanentOwner,
  isAdminPreview,
  badgeEquipped,
  onToggleBadge,
  onClose,
  onDeactivatePreview,
}: SlsOwnerWelcomeModalProps) {
  const [stage, setStage] = useState<'wrapped' | 'opened'>(initialStage);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  useEffect(() => {
    if (open) {
      setStage(initialStage);
    }
  }, [open, initialStage]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const safeName = (displayName || email.split('@')[0] || 'SLS Owner').trim();
  const initials = safeName
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sls-welcome-heading"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-[#0D1016] border border-red-500/25 shadow-[0_24px_80px_rgba(0,0,0,0.65)] text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle Crimson Ambient Top Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-52 w-96 rounded-full bg-red-600/20 blur-3xl"
        />

        {/* Top Bar */}
        <div className="relative flex items-center justify-between px-6 pt-5 pb-3 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Gift className="h-3.5 w-3.5 text-red-400 shrink-0" />
            <span className="font-medium text-zinc-200">
              {isAdminPreview ? 'SLS Owner Welcome · Admin Preview' : 'SLS Owner Welcome Gift'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close welcome gift"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {stage === 'wrapped' ? (
          <div className="relative px-6 py-8 sm:px-8 sm:py-10 text-center space-y-6">
            <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-2xl bg-red-500/15 border border-red-500/35 animate-pulse"
              />
              <button
                type="button"
                onClick={() => setStage('opened')}
                aria-label="Open SLS Owner welcome gift"
                className="relative h-20 w-20 rounded-2xl bg-gradient-to-b from-red-600 to-red-700 hover:from-red-500 hover:to-red-600 text-white shadow-[0_12px_32px_rgba(220,38,38,0.45)] flex items-center justify-center transition-transform duration-150 hover:scale-[1.04] active:scale-[0.97] cursor-pointer"
              >
                <Gift className="h-9 w-9" />
              </button>
            </div>

            <div className="space-y-2 max-w-sm mx-auto">
              <p className="text-xs font-medium text-red-400">
                Welcoming gift from Adam
              </p>
              <h2
                id="sls-welcome-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance"
              >
                Welcome, SLS Owner
              </h2>
              <p className="text-sm text-zinc-400 leading-relaxed">
                A welcoming gift from Adam — your custom SLS Owner welcome and exclusive SLS badge are waiting for your account.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setStage('opened')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-red-600 hover:bg-red-500 text-white shadow-[0_8px_24px_rgba(220,38,38,0.35)] transition-colors whitespace-nowrap"
              >
                <Gift className="h-4 w-4 shrink-0" />
                Open Welcome Gift
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2.5 rounded-xl text-sm font-medium text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors whitespace-nowrap"
              >
                Open Later
              </button>
            </div>
          </div>
        ) : (
          <div className="relative px-6 py-6 sm:px-7 space-y-6">
            {/* Hero Crest + Welcome Header */}
            <div className="flex items-center gap-4">
              <div className="relative h-16 w-16 rounded-xl overflow-hidden bg-black ring-1 ring-red-500/60 shadow-[0_0_24px_rgba(220,38,38,0.32)] shrink-0 flex items-center justify-center">
                {!heroImgFailed ? (
                  <img
                    src={SLS_BADGE_IMAGE_URL}
                    alt="SLS Owner emblem"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="font-display text-lg font-extrabold text-white">SLS</span>
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-xs text-red-400 font-medium">
                  <span>
                    Welcoming gift from Adam · {isPermanentOwner ? 'Permanent VIP' : 'Admin Preview'}
                  </span>
                </div>
                <h2
                  id="sls-welcome-heading"
                  className="font-display text-2xl font-bold tracking-tight text-white text-balance"
                >
                  Welcome, SLS Owner
                </h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Glad to have you on adamx. Your custom SLS crest badge is unlocked and ready to display next to your username.
                </p>
              </div>
            </div>

            {/* Live Username + Badge Preview */}
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-zinc-400">
                  Live Username Preview
                </span>
                <span className="text-xs text-zinc-400">
                  {badgeEquipped ? 'Equipped' : 'Hidden'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.08] text-xs font-display font-bold text-white shrink-0">
                    {initials || 'SL'}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-semibold text-white truncate">
                        {safeName}
                      </span>
                      {badgeEquipped && <SlsOwnerBadge size="sm" />}
                    </div>
                    <p className="text-[11px] font-mono text-zinc-500 truncate">
                      {email}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onToggleBadge}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    badgeEquipped
                      ? 'bg-red-600/20 text-red-300 border border-red-500/40 hover:bg-red-600/30'
                      : 'bg-white/[0.07] text-zinc-200 border border-white/10 hover:bg-white/[0.12]'
                  }`}
                >
                  {badgeEquipped ? (
                    <>
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      Badge On
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3.5 w-3.5 shrink-0" />
                      Badge Off
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Clean Hairline-Separated Perks */}
            <div className="divide-y divide-white/[0.06] text-xs">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-zinc-400">SLS Username Badge</span>
                <span className="text-zinc-200 font-medium text-right">
                  Shown next to your name in Public Chat &amp; Sidebar
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-zinc-400">Account Status</span>
                <span className="text-zinc-200 font-medium text-right inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-red-400 shrink-0" />
                  {isPermanentOwner ? 'Permanent SLS Owner' : 'Owner Test Preview'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-zinc-400">Quick Access</span>
                <span className="text-zinc-200 font-medium text-right">
                  Reopen anytime from the Gift icon in the sidebar
                </span>
              </div>
            </div>

            {/* Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/[0.06]">
              {isAdminPreview && onDeactivatePreview ? (
                <button
                  type="button"
                  onClick={onDeactivatePreview}
                  className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-300 hover:text-white bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 transition-colors whitespace-nowrap"
                >
                  Deactivate Preview
                </button>
              ) : (
                <span className="text-[11px] text-zinc-500">
                  Unlocked permanently for SLS Owner
                </span>
              )}

              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white transition-colors whitespace-nowrap"
              >
                Continue to adamx
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
