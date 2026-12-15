import { describe, expect, it } from 'vitest';
import { positionNotificationMenu } from './notificationPosition';

describe('notification panel placement', () => {
  const widths = [320, 360, 390, 430, 768, 820, 1280, 1440];

  for (const width of widths) {
    it(`stays inside a ${width}px viewport for a bell at the right edge`, () => {
      const anchor = { left: width - 60, right: width - 20, top: 40, bottom: 70 };
      const result = positionNotificationMenu(anchor, { width, height: 720 });
      expect(result.left).toBeGreaterThanOrEqual(12);
      expect(result.left + result.width).toBeLessThanOrEqual(width - 12);
      expect(result.top).toBeGreaterThanOrEqual(12);
      expect(result.maxHeight).toBeGreaterThan(0);
    });

    it(`stays inside a ${width}px viewport for a bell at the left edge`, () => {
      const anchor = { left: 4, right: 34, top: 40, bottom: 70 };
      const result = positionNotificationMenu(
        anchor,
        { width, height: 720 },
        { left: 8, right: 8 },
      );
      expect(result.left).toBeGreaterThanOrEqual(20);
      expect(result.left + result.width).toBeLessThanOrEqual(width - 20);
    });
  }

  it('uses a nearly full-width panel on a narrow phone', () => {
    const result = positionNotificationMenu(
      { left: 260, right: 300, top: 40, bottom: 70 },
      { width: 320, height: 640 },
    );
    expect(result.width).toBe(296);
    expect(result.left).toBe(12);
  });

  it('aligns to the bell on desktop without exceeding the maximum width', () => {
    const result = positionNotificationMenu(
      { left: 1300, right: 1340, top: 40, bottom: 70 },
      { width: 1440, height: 900 },
    );
    expect(result.width).toBe(360);
    expect(result.left).toBe(980);
  });

  it('places the panel above the bell when there is no room below', () => {
    const result = positionNotificationMenu(
      { left: 300, right: 340, top: 600, bottom: 630 },
      { width: 390, height: 640 },
    );
    expect(result.top).toBeLessThan(600);
    expect(result.maxHeight).toBeGreaterThan(0);
  });
});
