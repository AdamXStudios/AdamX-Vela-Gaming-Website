import { useEffect, useRef } from 'react';
import type { CursorStyleId } from '../types';

interface CustomCursorProps {
  style: CursorStyleId;
  disabled?: boolean;
}

type PointerContext = 'default' | 'interactive' | 'text' | 'iframe';

const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'password',
  'tel',
  'number',
]);

function detectPointerContext(target: EventTarget | null): PointerContext {
  if (!(target instanceof Element)) return 'default';
  const tag = target.tagName;
  if (tag === 'IFRAME') return 'iframe';
  if (tag === 'TEXTAREA') return 'text';
  if (tag === 'INPUT') {
    const input = target as HTMLInputElement;
    if (TEXT_INPUT_TYPES.has((input.type || 'text').toLowerCase())) {
      return 'text';
    }
    return 'interactive';
  }
  if ((target as HTMLElement).isContentEditable) return 'text';
  if (
    target.closest(
      'a, button, [role="button"], [role="menuitem"], [role="tab"], select, summary, label, input[type="range"], input[type="checkbox"], input[type="radio"]'
    )
  ) {
    return 'interactive';
  }
  return 'default';
}

export function CustomCursor({ style, disabled = false }: CustomCursorProps) {
  const coreRef = useRef<HTMLDivElement | null>(null);
  const followerRef = useRef<HTMLDivElement | null>(null);
  const rippleRef = useRef<HTMLDivElement | null>(null);

  const isEnabled = style !== 'system' && !disabled;

  useEffect(() => {
    const root = document.documentElement;
    if (!isEnabled || typeof window === 'undefined') {
      delete root.dataset.customCursor;
      return;
    }

    // Only activate on fine desktop pointers (mice / trackpads), never touch screens
    const finePointerMq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!finePointerMq.matches || reducedMotionMq.matches) {
      delete root.dataset.customCursor;
      return;
    }

    const core = coreRef.current;
    const follower = followerRef.current;
    const ripple = rippleRef.current;
    if (!core || !follower || !ripple) return;

    root.dataset.customCursor = 'active';

    let visible = false;
    let isDown = false;
    let context: PointerContext = 'default';
    let lastTarget: EventTarget | null = null;

    // Target pointer coordinates (exact 0ms position)
    let tx = -200;
    let ty = -200;

    // Smoothed follower coordinates
    let rx = -200;
    let ry = -200;

    // Smooth visual scale & rotation state
    let currentRingScale = 1;
    let targetRingScale = 1;
    let currentRot = 0;

    // Demand-driven RAF loop (0% CPU when mouse stops moving)
    let rafId = 0;
    let lastTs = 0;

    const applyVisualContext = () => {
      if (!visible || context === 'iframe') {
        core.style.opacity = '0';
        follower.style.opacity = '0';
        return;
      }

      core.style.opacity = '1';
      follower.style.opacity = context === 'text' && style !== 'spotlight' ? '0.28' : '1';

      core.dataset.mode = context;
      follower.dataset.mode = context;
      core.dataset.pressed = isDown ? 'true' : 'false';
      follower.dataset.pressed = isDown ? 'true' : 'false';

      if (style === 'adaptive') {
        targetRingScale =
          isDown ? 0.78 : context === 'interactive' ? 1.52 : context === 'text' ? 0.4 : 1;
      } else if (style === 'precision') {
        targetRingScale =
          isDown ? 0.72 : context === 'interactive' ? 1.28 : context === 'text' ? 0.45 : 1;
      } else {
        // spotlight
        targetRingScale = isDown ? 0.85 : context === 'interactive' ? 1.22 : 1;
      }
    };

    const scheduleFrame = () => {
      if (rafId !== 0) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(step);
    };

    const step = (now: number) => {
      rafId = 0;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      // Frame-rate independent critically-damped exponential smoothing (consistent at 60/120/240Hz)
      const followRate = style === 'precision' ? 28 : style === 'spotlight' ? 14 : 21;
      const alpha = 1 - Math.exp(-followRate * dt);
      const scaleAlpha = 1 - Math.exp(-18 * dt);

      const dx = tx - rx;
      const dy = ty - ry;
      rx += dx * alpha;
      ry += dy * alpha;
      currentRingScale += (targetRingScale - currentRingScale) * scaleAlpha;

      // 0ms snap core pointer
      const coreScale = isDown ? 0.76 : context === 'interactive' ? 0.65 : 1;
      core.style.transform = `translate3d(${tx}px, ${ty}px, 0) translate3d(-50%, -50%, 0) scale(${coreScale})`;

      if (style === 'adaptive') {
        // Subtle velocity stretch for a tactile flagship glide feel
        const speed = Math.hypot(dx, dy);
        const stretch = context === 'default' && !isDown ? Math.min(0.24, speed * 0.0065) : 0;
        if (stretch > 0.015) {
          const angle = Math.atan2(dy, dx);
          const sx = currentRingScale * (1 + stretch);
          const sy = currentRingScale * (1 - stretch * 0.45);
          follower.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate3d(-50%, -50%, 0) rotate(${angle}rad) scale(${sx}, ${sy})`;
        } else {
          follower.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate3d(-50%, -50%, 0) scale(${currentRingScale})`;
        }
      } else if (style === 'precision') {
        const targetRot = context === 'interactive' ? 45 : 0;
        currentRot += (targetRot - currentRot) * scaleAlpha;
        follower.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate3d(-50%, -50%, 0) rotate(${currentRot}deg) scale(${currentRingScale})`;
      } else {
        follower.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate3d(-50%, -50%, 0) scale(${currentRingScale})`;
      }

      const settled =
        Math.abs(tx - rx) < 0.15 &&
        Math.abs(ty - ry) < 0.15 &&
        Math.abs(targetRingScale - currentRingScale) < 0.004 &&
        (style !== 'precision' || Math.abs((context === 'interactive' ? 45 : 0) - currentRot) < 0.2);

      if (!settled && visible) {
        rafId = requestAnimationFrame(step);
      }
    };

    const triggerRipple = (x: number, y: number) => {
      ripple.style.transition = 'none';
      ripple.style.opacity = '0.55';
      ripple.style.transform = `translate3d(${x}px, ${y}px, 0) translate3d(-50%, -50%, 0) scale(0.35)`;
      // Force next-frame transition cleanly
      requestAnimationFrame(() => {
        ripple.style.transition =
          'transform 280ms cubic-bezier(0.16, 1, 0.3, 1), opacity 280ms ease-out';
        ripple.style.opacity = '0';
        ripple.style.transform = `translate3d(${x}px, ${y}px, 0) translate3d(-50%, -50%, 0) scale(1.75)`;
      });
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        visible = false;
        delete root.dataset.customCursor;
        applyVisualContext();
        return;
      }

      if (!root.dataset.customCursor) {
        root.dataset.customCursor = 'active';
      }

      tx = e.clientX;
      ty = e.clientY;

      if (!visible) {
        // Snap immediately on first entrance so cursor never flies in from off-screen
        rx = tx;
        ry = ty;
        visible = true;
      }

      if (e.target !== lastTarget) {
        lastTarget = e.target;
        context = detectPointerContext(e.target);
      }

      applyVisualContext();
      scheduleFrame();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      isDown = true;
      tx = e.clientX;
      ty = e.clientY;
      if (e.target !== lastTarget) {
        lastTarget = e.target;
        context = detectPointerContext(e.target);
      }
      if (context !== 'iframe') {
        triggerRipple(tx, ty);
      }
      applyVisualContext();
      scheduleFrame();
    };

    const onPointerUp = () => {
      isDown = false;
      applyVisualContext();
      scheduleFrame();
    };

    const onPointerLeave = () => {
      visible = false;
      isDown = false;
      applyVisualContext();
    };

    const onWindowBlur = () => {
      visible = false;
      isDown = false;
      applyVisualContext();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('blur', onWindowBlur);

    return () => {
      delete root.dataset.customCursor;
      if (rafId !== 0) cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [isEnabled, style]);

  if (!isEnabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[9999] overflow-hidden select-none"
    >
      {/* Pooled Click Ripple Ring */}
      <div
        ref={rippleRef}
        className="fixed left-0 top-0 h-8 w-8 rounded-full border border-emerald-500/80 opacity-0 will-change-transform"
      />

      {/* Follower Layer (Style-Specific) */}
      {style === 'adaptive' && (
        <div
          ref={followerRef}
          className="fixed left-0 top-0 h-8 w-8 rounded-full border-[1.5px] border-zinc-900/45 dark:border-zinc-100/55 bg-transparent opacity-0 will-change-transform transition-[border-color,background-color] duration-150 data-[mode=interactive]:border-emerald-500 data-[mode=interactive]:bg-emerald-500/12 data-[pressed=true]:border-emerald-500 data-[pressed=true]:bg-emerald-500/20"
        />
      )}

      {style === 'precision' && (
        <div
          ref={followerRef}
          className="fixed left-0 top-0 h-7 w-7 opacity-0 will-change-transform text-zinc-900/75 dark:text-zinc-100/80 transition-colors duration-150 data-[mode=interactive]:text-emerald-500 data-[pressed=true]:text-emerald-400"
        >
          <svg viewBox="0 0 28 28" className="h-full w-full" fill="none">
            <path d="M2 8V3H7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            <path d="M26 8V3H21" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            <path d="M2 20V25H7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            <path d="M26 20V25H21" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
        </div>
      )}

      {style === 'spotlight' && (
        <div
          ref={followerRef}
          className="fixed left-0 top-0 h-36 w-36 rounded-full opacity-0 will-change-transform transition-opacity duration-150"
          style={{
            background:
              'radial-gradient(circle, color-mix(in srgb, var(--color-emerald-500) 18%, transparent) 0%, color-mix(in srgb, var(--color-emerald-500) 6%, transparent) 42%, transparent 72%)',
          }}
        />
      )}

      {/* 0ms Precision Center Core (morphs into crisp I-beam over text inputs) */}
      <div
        ref={coreRef}
        className="fixed left-0 top-0 h-2 w-2 rounded-full bg-zinc-900 dark:bg-white shadow-[0_0_0_1px_rgba(255,255,255,0.65)] dark:shadow-[0_0_0_1px_rgba(0,0,0,0.65)] opacity-0 will-change-transform transition-[width,height,border-radius,background-color] duration-150 data-[mode=interactive]:bg-emerald-500 data-[mode=text]:w-[2px] data-[mode=text]:h-5 data-[mode=text]:rounded-xs data-[mode=text]:bg-emerald-500 data-[mode=text]:shadow-none"
      />
    </div>
  );
}
