import type { MouseEvent } from 'react';

/**
 * Updates --mx / --my CSS variables directly on the hovered card element
 * with zero React re-renders so radial spotlight borders stay at 120fps.
 */
export function handleSpotlightMove(e: MouseEvent<HTMLElement>): void {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  el.style.setProperty('--my', `${e.clientY - rect.top}px`);
}
