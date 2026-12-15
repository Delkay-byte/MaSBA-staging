export interface MenuViewport {
  width: number;
  height: number;
}

export interface MenuAnchor {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface MenuPosition {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
}

const GUTTER = 12;
const GAP = 8;
const MAX_WIDTH = 360;
const MIN_HEIGHT = 160;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Places the notification panel inside the visual viewport.
 * Pure so it can be tested at every supported phone width without a browser.
 */
export function positionNotificationMenu(
  anchor: MenuAnchor,
  viewport: MenuViewport,
  safeInset: { left: number; right: number } = { left: 0, right: 0 },
): MenuPosition {
  const minLeft = GUTTER + Math.max(0, safeInset.left);
  const maxRight = viewport.width - GUTTER - Math.max(0, safeInset.right);
  const available = Math.max(120, maxRight - minLeft);
  const width = Math.min(viewport.width <= 480 ? available : MAX_WIDTH, available);
  const left = clamp(anchor.right - width, minLeft, maxRight - width);

  const belowTop = anchor.bottom + GAP;
  const belowHeight = Math.min(viewport.height * 0.7, viewport.height - belowTop - GUTTER);
  if (belowHeight >= MIN_HEIGHT) {
    return { left, top: belowTop, width, maxHeight: belowHeight };
  }
  const aboveHeight = Math.min(viewport.height * 0.7, anchor.top - GAP - GUTTER);
  const top = Math.max(GUTTER, anchor.top - GAP - Math.max(MIN_HEIGHT, aboveHeight));
  return { left, top, width, maxHeight: Math.max(MIN_HEIGHT, aboveHeight) };
}

/** Reads CSS safe-area custom properties; jsdom and old browsers return zero. */
export function safeAreaInsets(): { left: number; right: number } {
  if (typeof getComputedStyle !== 'function') return { left: 0, right: 0 };
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => {
    const value = Number.parseFloat(style.getPropertyValue(name));
    return Number.isFinite(value) ? value : 0;
  };
  return { left: read('--masba-safe-left'), right: read('--masba-safe-right') };
}
