import React, {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';

export interface AutoGrowTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Minimum number of visible lines */
  minRows: number;
  /** Allow manual vertical resize handle while still auto-growing with content */
  allowManualResize?: boolean;
}

const useIsoLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Textarea that automatically grows to fit its content starting from `minRows`.
 * When `allowManualResize` is enabled, respects manual vertical drags as a floor
 * while continuing to expand when content grows taller.
 */
export const AutoGrowTextarea = forwardRef<
  HTMLTextAreaElement,
  AutoGrowTextareaProps
>(function AutoGrowTextarea(
  { minRows, allowManualResize = false, className = '', value, onPointerUp, ...rest },
  forwardedRef
) {
  const innerRef = useRef<HTMLTextAreaElement | null>(null);
  const manualFloorRef = useRef<number>(0);
  const lastComputedHeightRef = useRef<number>(0);

  const setRefs = useCallback(
    (node: HTMLTextAreaElement | null) => {
      innerRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef]
  );

  const syncHeight = useCallback(() => {
    const el = innerRef.current;
    if (!el || typeof window === 'undefined') return;

    const cs = window.getComputedStyle(el);
    const parsedLineHeight = parseFloat(cs.lineHeight);
    const fontSize = parseFloat(cs.fontSize) || 12;
    const lineHeight = Number.isFinite(parsedLineHeight)
      ? parsedLineHeight
      : fontSize * 1.5;
    const paddingY =
      (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const borderY =
      (parseFloat(cs.borderTopWidth) || 0) +
      (parseFloat(cs.borderBottomWidth) || 0);
    const minHeight = Math.ceil(lineHeight * minRows + paddingY + borderY);

    const prevScrollX = window.scrollX;
    const prevScrollY = window.scrollY;
    el.style.height = 'auto';
    const contentHeight = el.scrollHeight + borderY;
    const floor = allowManualResize
      ? Math.max(minHeight, manualFloorRef.current)
      : minHeight;
    const targetHeight = Math.max(floor, contentHeight);

    el.style.height = `${targetHeight}px`;
    lastComputedHeightRef.current = targetHeight;
    if (window.scrollY !== prevScrollY || window.scrollX !== prevScrollX) {
      window.scrollTo(prevScrollX, prevScrollY);
    }
  }, [minRows, allowManualResize]);

  useIsoLayoutEffect(() => {
    syncHeight();
  }, [value, syncHeight]);

  // Recalculate when container width changes (e.g. toggling side-by-side preview or resizing viewport)
  useEffect(() => {
    const el = innerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let lastWidth = el.clientWidth;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextWidth = Math.round(entry.contentRect.width);
        if (nextWidth > 0 && nextWidth !== lastWidth) {
          lastWidth = nextWidth;
          syncHeight();
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncHeight]);

  const handlePointerUp = (e: React.PointerEvent<HTMLTextAreaElement>) => {
    if (allowManualResize && innerRef.current) {
      const currentHeight = innerRef.current.offsetHeight;
      if (Math.abs(currentHeight - lastComputedHeightRef.current) > 3) {
        manualFloorRef.current = currentHeight;
        lastComputedHeightRef.current = currentHeight;
      }
    }
    onPointerUp?.(e);
  };

  return (
    <textarea
      {...rest}
      ref={setRefs}
      rows={minRows}
      value={value}
      onPointerUp={handlePointerUp}
      className={`${allowManualResize ? 'resize-y overflow-y-auto' : 'resize-none overflow-hidden'} ${className}`.trim()}
    />
  );
});
