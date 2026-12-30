import { useEffect, useRef } from 'react';
import type { AccentColorId } from '../../types';

interface AmbientFieldProps {
  theme: 'dark' | 'light';
  accentColor?: AccentColorId;
  reducedMotionOverride?: boolean;
  stepIndex: number;
  burstNonce?: number;
}

interface FloatingNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  phase: number;
}

const ACCENT_RGB: Record<AccentColorId, { dark: [number, number, number]; light: [number, number, number] }> = {
  emerald: { dark: [16, 185, 129], light: [5, 150, 105] },
  blue: { dark: [59, 130, 246], light: [37, 99, 235] },
  cyan: { dark: [6, 182, 212], light: [8, 145, 178] },
  amber: { dark: [245, 158, 11], light: [217, 119, 6] },
  violet: { dark: [139, 92, 246], light: [124, 58, 237] },
  rose: { dark: [244, 63, 94], light: [225, 29, 72] },
};

export function AmbientField({
  theme,
  accentColor = 'emerald',
  reducedMotionOverride = false,
  stepIndex,
  burstNonce = 0,
}: AmbientFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: -1000, y: -1000, active: false });
  const burstRef = useRef({ strength: 0 });
  const stepRef = useRef(stepIndex);
  const themeRef = useRef(theme);
  const accentRef = useRef<AccentColorId>(accentColor);
  const reducedRef = useRef(reducedMotionOverride);

  stepRef.current = stepIndex;
  themeRef.current = theme;
  accentRef.current = accentColor;
  reducedRef.current = reducedMotionOverride;

  useEffect(() => {
    if (burstNonce > 0) {
      burstRef.current.strength = 1;
    }
  }, [burstNonce]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const systemReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let nodes: FloatingNode[] = [];

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(44, Math.max(20, Math.floor((width * height) / 38000)));
      nodes = Array.from({ length: count }, (_, idx) => ({
        x: (idx * 173.3) % Math.max(1, width),
        y: (idx * 251.7) % Math.max(1, height),
        vx: ((idx % 7) - 3) * 0.08 + 0.03,
        vy: (((idx * 3) % 7) - 3) * 0.07 - 0.02,
        radius: 1.2 + (idx % 3) * 0.55,
        phase: idx * 0.7,
      }));
    };

    resize();
    window.addEventListener('resize', resize);

    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current.x = e.clientX;
      pointerRef.current.y = e.clientY;
      pointerRef.current.active = true;
    };

    const onPointerLeave = () => {
      pointerRef.current.active = false;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });

    let smoothOrbX = width * 0.5;
    let smoothOrbY = height * 0.35;
    let curR = ACCENT_RGB[accentRef.current].dark[0];
    let curG = ACCENT_RGB[accentRef.current].dark[1];
    let curB = ACCENT_RGB[accentRef.current].dark[2];

    const renderFrame = (timeMs: number) => {
      const t = timeMs * 0.001;
      const isDark = themeRef.current === 'dark';
      const step = stepRef.current;
      const calm = systemReducedMotion || reducedRef.current;

      const palette = ACCENT_RGB[accentRef.current] ?? ACCENT_RGB.emerald;
      const targetRgb = isDark ? palette.dark : palette.light;
      curR += (targetRgb[0] - curR) * 0.08;
      curG += (targetRgb[1] - curG) * 0.08;
      curB += (targetRgb[2] - curB) * 0.08;
      const rgbStr = `${Math.round(curR)}, ${Math.round(curG)}, ${Math.round(curB)}`;

      ctx.clearRect(0, 0, width, height);

      // Step-choreographed ambient glow position
      const targetOrbX =
        step === 0 || step === 8
          ? width * 0.5
          : width * (0.24 + ((step * 0.11) % 0.54));
      const targetOrbY =
        step === 0 ? height * 0.36 : step === 8 ? height * 0.45 : height * 0.42;

      smoothOrbX += (targetOrbX - smoothOrbX) * (calm ? 0.12 : 0.045);
      smoothOrbY += (targetOrbY - smoothOrbY) * (calm ? 0.12 : 0.045);

      const burst = burstRef.current.strength;
      if (burst > 0.005) {
        burstRef.current.strength *= 0.94;
      } else {
        burstRef.current.strength = 0;
      }

      // Soft primary radial glow
      const orbRadius = Math.max(width, height) * (0.44 + burst * 0.18);
      const primaryGrad = ctx.createRadialGradient(
        smoothOrbX,
        smoothOrbY,
        0,
        smoothOrbX,
        smoothOrbY,
        orbRadius
      );
      if (isDark) {
        primaryGrad.addColorStop(0, `rgba(${rgbStr}, ${0.12 + burst * 0.12})`);
        primaryGrad.addColorStop(0.45, `rgba(${rgbStr}, ${0.038 + burst * 0.04})`);
        primaryGrad.addColorStop(1, 'rgba(10, 12, 16, 0)');
      } else {
        primaryGrad.addColorStop(0, `rgba(${rgbStr}, ${0.095 + burst * 0.08})`);
        primaryGrad.addColorStop(0.5, `rgba(${rgbStr}, ${0.025 + burst * 0.025})`);
        primaryGrad.addColorStop(1, 'rgba(250, 250, 250, 0)');
      }
      ctx.fillStyle = primaryGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle pointer-following spotlight
      if (pointerRef.current.active && !calm) {
        const px = pointerRef.current.x;
        const py = pointerRef.current.y;
        const pGrad = ctx.createRadialGradient(px, py, 0, px, py, 260);
        pGrad.addColorStop(0, `rgba(${rgbStr}, ${isDark ? 0.075 : 0.06})`);
        pGrad.addColorStop(1, `rgba(${rgbStr}, 0)`);
        ctx.fillStyle = pGrad;
        ctx.fillRect(0, 0, width, height);
      }

      // Precision architectural dot grid
      const spacing = 44;
      ctx.fillStyle = isDark
        ? 'rgba(161, 161, 170, 0.085)'
        : 'rgba(113, 113, 122, 0.11)';
      for (let gx = (width % spacing) * 0.5; gx < width; gx += spacing) {
        for (let gy = (height % spacing) * 0.5; gy < height; gy += spacing) {
          ctx.fillRect(gx, gy, 1.25, 1.25);
        }
      }

      // Floating subtle constellation nodes + hairline links
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!calm) {
          n.x += n.vx;
          n.y += n.vy;

          if (n.x < -20) n.x = width + 20;
          if (n.x > width + 20) n.x = -20;
          if (n.y < -20) n.y = height + 20;
          if (n.y > height + 20) n.y = -20;
        }

        const pulse = calm ? 0.7 : 0.55 + Math.sin(t * 1.1 + n.phase) * 0.3;
        const distToPointer =
          pointerRef.current.active && !calm
            ? Math.hypot(n.x - pointerRef.current.x, n.y - pointerRef.current.y)
            : 999;
        const nearBoost = distToPointer < 190 ? (1 - distToPointer / 190) * 0.55 : 0;

        for (let j = i + 1; j < nodes.length; j++) {
          const m = nodes[j];
          const d = Math.hypot(n.x - m.x, n.y - m.y);
          if (d < 135) {
            const alpha = (1 - d / 135) * (isDark ? 0.095 : 0.08);
            ctx.strokeStyle = `rgba(${rgbStr}, ${alpha})`;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.moveTo(n.x, n.y);
            ctx.lineTo(m.x, m.y);
            ctx.stroke();
          }
        }

        ctx.fillStyle = `rgba(${rgbStr}, ${0.22 * pulse + nearBoost})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius + nearBoost * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
