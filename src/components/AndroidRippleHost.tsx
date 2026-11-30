import React, { useEffect, useState } from 'react';

interface ActiveRipple {
  id: number;
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius: string;
  originX: number;
  originY: number;
  diameter: number;
  color: string;
}

let nextRippleId = 1;

/**
 * Global Android 17 / Material 3 Expressive pointer-origin ink ripple overlay.
 * Renders in a fixed viewport overlay clipped to the clicked button's exact bounding box
 * and border-radius, so it never mutates React button children or clips external bursts.
 */
export const AndroidRippleHost: React.FC = () => {
  const [ripples, setRipples] = useState<ActiveRipple[]>([]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reducedQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');

    const handlePointerDown = (event: PointerEvent) => {
      if (reducedQuery?.matches) return;
      if (event.button !== 0 && event.pointerType === 'mouse') return;

      const target = event.target as HTMLElement | null;
      const button = target?.closest('button:not(:disabled), [role="button"]:not([aria-disabled="true"])') as HTMLElement | null;
      if (!button) return;

      const rect = button.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 12) return;

      const style = window.getComputedStyle(button);
      const borderRadius = style.borderRadius || '12px';

      // Adapt ink tint subtly based on whether button has dark/accent fill or light/transparent surface
      const bg = style.backgroundColor || '';
      const isFilledAccent =
        bg.includes('30, 91, 69') ||
        bg.includes('76, 166, 131') ||
        bg.includes('180, 83, 9') ||
        bg.includes('245, 158, 11') ||
        bg.includes('28, 25, 23');
      const isDarkDoc = document.documentElement.classList.contains('dark');

      const color = isFilledAccent
        ? 'rgba(255, 255, 255, 0.24)'
        : isDarkDoc
          ? 'rgba(76, 166, 131, 0.20)'
          : 'rgba(30, 91, 69, 0.14)';

      const originX = event.clientX - rect.left;
      const originY = event.clientY - rect.top;
      const maxDistX = Math.max(originX, rect.width - originX);
      const maxDistY = Math.max(originY, rect.height - originY);
      const diameter = Math.hypot(maxDistX, maxDistY) * 2.15;

      const id = nextRippleId++;
      const ripple: ActiveRipple = {
        id,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        borderRadius,
        originX,
        originY,
        diameter,
        color,
      };

      setRipples((prev) => [...prev.slice(-6), ripple]);

      window.setTimeout(() => {
        setRipples((prev) => prev.filter((item) => item.id !== id));
      }, 520);
    };

    document.addEventListener('pointerdown', handlePointerDown, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, []);

  if (ripples.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[9999] overflow-hidden"
    >
      {ripples.map((r) => (
        <div
          key={r.id}
          style={{
            position: 'fixed',
            left: `${r.left}px`,
            top: `${r.top}px`,
            width: `${r.width}px`,
            height: `${r.height}px`,
            borderRadius: r.borderRadius,
            overflow: 'hidden',
          }}
        >
          <span
            className="m3-ink-ripple"
            style={{
              left: `${r.originX - r.diameter / 2}px`,
              top: `${r.originY - r.diameter / 2}px`,
              width: `${r.diameter}px`,
              height: `${r.diameter}px`,
              backgroundColor: r.color,
            }}
          />
        </div>
      ))}
    </div>
  );
};
