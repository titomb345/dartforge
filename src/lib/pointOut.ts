import { PANEL_ACCENT } from './accents';
import type { Panel } from '../types';

/** A line around a pinned panel for a moment: here it is */
export function pointOut(panel: Panel): void {
  const el = document.querySelector(`[data-pinned-panel="${panel}"]`);
  if (!el) return;
  const { left, top, width, height } = el.getBoundingClientRect();
  // (Over the panel: some of what is in it lies over its own outline)
  const line = document.createElement('div');
  line.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${width}px;height:${height}px;z-index:90;pointer-events:none;border-radius:8px;border:2px solid ${PANEL_ACCENT[panel]}`;
  document.body.appendChild(line);
  const fade = line.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], 900);
  fade.onfinish = () => line.remove();
}
