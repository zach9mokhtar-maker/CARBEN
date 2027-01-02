import {useCallback, useEffect, useRef} from 'react';

const SPRING_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('[data-no-swipe], input, textarea, select, [role="slider"], [role="radio"], audio, video'),
  );
}

export interface SwipeDownDismissOptions {
  enabled?: boolean;
  threshold?: number;
  velocityThreshold?: number;
  onDismiss: () => void;
}

/**
 * Hardware-accelerated swipe-down-to-dismiss gesture for bottom sheets and modals.
 * Mutates transform directly on the DOM node during drag for locked 60fps performance.
 */
export function useSwipeDownDismiss<T extends HTMLElement = HTMLDivElement>({
  enabled = true,
  threshold = 84,
  velocityThreshold = 0.52,
  onDismiss,
}: SwipeDownDismissOptions) {
  const sheetRef = useRef<T | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const stateRef = useRef<{
    tracking: boolean;
    dragging: boolean;
    startX: number;
    startY: number;
    startTime: number;
    lastY: number;
    scrollEl: HTMLElement | null;
  }>({
    tracking: false,
    dragging: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    lastY: 0,
    scrollEl: null,
  });

  const resetStyles = useCallback((animate = true) => {
    const el = sheetRef.current;
    const backdrop = backdropRef.current;
    if (el) {
      el.style.transition = animate ? `transform 240ms ${SPRING_EASE}` : 'none';
      el.style.transform = 'translate3d(0, 0, 0)';
      if (animate) {
        window.setTimeout(() => {
          if (!stateRef.current.dragging && sheetRef.current === el) {
            el.style.transition = '';
          }
        }, 250);
      }
    }
    if (backdrop) {
      backdrop.style.transition = animate ? `opacity 220ms ${SPRING_EASE}` : 'none';
      backdrop.style.opacity = '';
    }
  }, []);

  const dismissWithAnimation = useCallback(() => {
    const el = sheetRef.current;
    const backdrop = backdropRef.current;
    if (!el) {
      onDismissRef.current();
      return;
    }
    el.style.transition = `transform 190ms ${SPRING_EASE}`;
    el.style.transform = 'translate3d(0, 100%, 0)';
    if (backdrop) {
      backdrop.style.transition = `opacity 190ms ${SPRING_EASE}`;
      backdrop.style.opacity = '0';
    }
    window.setTimeout(() => {
      onDismissRef.current();
    }, 175);
  }, []);

  const onTouchStart = useCallback(
    (event: React.TouchEvent<HTMLElement>) => {
      if (!enabled) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (shouldIgnoreSwipeTarget(event.target)) return;
      const target = event.target as HTMLElement | null;
      const sheet = sheetRef.current;
      if (!sheet) return;
      // Find the nearest scrollable element inside the sheet (if user touched inside a scrolled list)
      let scrollEl: HTMLElement | null = null;
      if (sheet.scrollHeight > sheet.clientHeight + 2 && sheet.scrollTop > 0) {
        scrollEl = sheet;
      } else {
        let cur: HTMLElement | null = target;
        while (cur && cur !== sheet) {
          if (cur.scrollHeight > cur.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(cur).overflowY)) {
            scrollEl = cur;
            break;
          }
          cur = cur.parentElement;
        }
      }
      stateRef.current = {
        tracking: true,
        dragging: false,
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: performance.now(),
        lastY: touch.clientY,
        scrollEl,
      };
    },
    [enabled],
  );

  const onTouchMove = useCallback(
    (event: React.TouchEvent<HTMLElement>) => {
      const s = stateRef.current;
      if (!enabled || !s.tracking) return;
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - s.startX;
      const dy = touch.clientY - s.startY;
      s.lastY = touch.clientY;

      if (!s.dragging) {
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
          s.tracking = false;
          return;
        }
        if (dy < -8) {
          s.tracking = false;
          return;
        }
        if (dy > 8) {
          if (s.scrollEl && s.scrollEl.scrollTop > 2) {
            s.tracking = false;
            return;
          }
          s.dragging = true;
          const el = sheetRef.current;
          if (el) {
            el.style.transition = 'none';
            el.style.willChange = 'transform';
          }
          if (backdropRef.current) {
            backdropRef.current.style.transition = 'none';
          }
        }
      }

      if (s.dragging) {
        const offset = dy >= 0 ? dy : -Math.sqrt(-dy) * 2.2;
        const el = sheetRef.current;
        if (el) {
          el.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
        }
        if (backdropRef.current) {
          const progress = Math.max(0, Math.min(1, offset / 320));
          backdropRef.current.style.opacity = String(1 - progress * 0.65);
        }
      }
    },
    [enabled],
  );

  const onTouchEnd = useCallback(() => {
    const s = stateRef.current;
    if (!s.tracking && !s.dragging) return;
    const wasDragging = s.dragging;
    const dy = s.lastY - s.startY;
    const elapsed = Math.max(1, performance.now() - s.startTime);
    const velocity = dy / elapsed;
    s.tracking = false;
    s.dragging = false;
    s.scrollEl = null;

    if (!wasDragging) return;
    if (dy > threshold || (velocity > velocityThreshold && dy > 32)) {
      try {
        navigator.vibrate?.(6);
      } catch {
        // ignore unsupported haptics
      }
      dismissWithAnimation();
    } else {
      resetStyles(true);
    }
  }, [dismissWithAnimation, resetStyles, threshold, velocityThreshold]);

  // Attach a non-passive touchmove on the sheet element while active so iOS Safari doesn't bounce
  useEffect(() => {
    const el = sheetRef.current;
    if (!el || !enabled) return;
    const handleNativeMove = (event: TouchEvent) => {
      if (stateRef.current.dragging) {
        event.preventDefault();
      }
    };
    el.addEventListener('touchmove', handleNativeMove, {passive: false});
    return () => {
      el.removeEventListener('touchmove', handleNativeMove);
    };
  }, [enabled]);

  return {
    sheetRef,
    backdropRef,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
  };
}

export interface HorizontalSwipeTabsOptions<T extends string> {
  tabs: readonly T[];
  activeTab: T;
  onChange: (next: T) => void;
  isRtl?: boolean;
  enabled?: boolean;
  threshold?: number;
  velocityThreshold?: number;
}

/**
 * Physics-based horizontal swipe gesture for switching between tabs with elastic live feedback.
 * Respects RTL direction and never interferes with vertical scrolling or [data-no-swipe] regions.
 */
export function useHorizontalSwipeTabs<T extends string, E extends HTMLElement = HTMLDivElement>({
  tabs,
  activeTab,
  onChange,
  isRtl = false,
  enabled = true,
  threshold = 54,
  velocityThreshold = 0.38,
}: HorizontalSwipeTabsOptions<T>) {
  const containerRef = useRef<E | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  const stateRef = useRef<{
    tracking: boolean;
    locked: 'none' | 'horizontal' | 'vertical';
    startX: number;
    startY: number;
    lastX: number;
    startTime: number;
  }>({
    tracking: false,
    locked: 'none',
    startX: 0,
    startY: 0,
    lastX: 0,
    startTime: 0,
  });

  const resetContainer = useCallback((animate = true) => {
    const el = containerRef.current;
    if (!el) return;
    el.style.transition = animate ? `transform 220ms ${SPRING_EASE}` : 'none';
    el.style.transform = 'translate3d(0, 0, 0)';
    if (animate) {
      window.setTimeout(() => {
        if (stateRef.current.locked === 'none' && containerRef.current === el) {
          el.style.transition = '';
        }
      }, 230);
    }
  }, []);

  const onTouchStart = useCallback(
    (event: React.TouchEvent<HTMLElement>) => {
      if (!enabled) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (shouldIgnoreSwipeTarget(event.target)) return;
      // Ignore edge touches so iOS system swipe-back / app edge swipe-back wins
      if (touch.clientX < 28 || touch.clientX > window.innerWidth - 28) return;
      stateRef.current = {
        tracking: true,
        locked: 'none',
        startX: touch.clientX,
        startY: touch.clientY,
        lastX: touch.clientX,
        startTime: performance.now(),
      };
    },
    [enabled],
  );

  const onTouchMove = useCallback(
    (event: React.TouchEvent<HTMLElement>) => {
      const s = stateRef.current;
      if (!enabled || !s.tracking) return;
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - s.startX;
      const dy = touch.clientY - s.startY;
      s.lastX = touch.clientX;

      if (s.locked === 'none') {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
          s.locked = 'vertical';
          s.tracking = false;
          return;
        }
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          s.locked = 'horizontal';
          const el = containerRef.current;
          if (el) {
            el.style.transition = 'none';
            el.style.willChange = 'transform';
          }
        }
      }

      if (s.locked === 'horizontal') {
        const el = containerRef.current;
        if (!el) return;
        const idx = tabsRef.current.indexOf(activeTabRef.current);
        const dirStep = isRtl ? (dx > 0 ? 1 : -1) : dx < 0 ? 1 : -1;
        const hasNeighbor =
          (dirStep === 1 && idx < tabsRef.current.length - 1) ||
          (dirStep === -1 && idx > 0);
        const resistance = hasNeighbor ? 0.28 : 0.12;
        const visualOffset = Math.max(-44, Math.min(44, dx * resistance));
        el.style.transform = `translate3d(${visualOffset.toFixed(1)}px, 0, 0)`;
      }
    },
    [enabled, isRtl],
  );

  const onTouchEnd = useCallback(() => {
    const s = stateRef.current;
    if (!s.tracking && s.locked !== 'horizontal') return;
    const wasHorizontal = s.locked === 'horizontal';
    const dx = s.lastX - s.startX;
    const elapsed = Math.max(1, performance.now() - s.startTime);
    const velocity = Math.abs(dx) / elapsed;
    s.tracking = false;
    s.locked = 'none';

    if (!wasHorizontal) return;
    resetContainer(true);

    const movedEnough = Math.abs(dx) > threshold || (velocity > velocityThreshold && Math.abs(dx) > 26);
    if (!movedEnough) return;

    const list = tabsRef.current;
    const idx = list.indexOf(activeTabRef.current);
    if (idx < 0) return;
    // In LTR: swipe left (dx < 0) advances to next tab. In RTL: swipe right (dx > 0) advances.
    const nextIdx = isRtl ? (dx > 0 ? idx + 1 : idx - 1) : dx < 0 ? idx + 1 : idx - 1;
    if (nextIdx >= 0 && nextIdx < list.length && nextIdx !== idx) {
      try {
        navigator.vibrate?.(6);
      } catch {
        // ignore unsupported haptics
      }
      onChangeRef.current(list[nextIdx]);
    }
  }, [isRtl, resetContainer, threshold, velocityThreshold]);

  return {
    containerRef,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
  };
}

export interface EdgeSwipeBackOptions {
  isRtl?: boolean;
  enabled?: boolean;
  edgeOnly?: boolean;
  edgeWidth?: number;
  direction?: 'back' | 'drawer-close';
  onComplete: () => void;
}

/**
 * Natural Telegram-style horizontal swipe-back / swipe-close with live 60fps translate3d tracking.
 */
export function useHorizontalDismiss<T extends HTMLElement = HTMLDivElement>({
  isRtl = false,
  enabled = true,
  edgeOnly = true,
  edgeWidth = 44,
  direction = 'back',
  onComplete,
}: EdgeSwipeBackOptions) {
  const panelRef = useRef<T | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const stateRef = useRef<{
    tracking: boolean;
    dragging: boolean;
    startX: number;
    startY: number;
    lastX: number;
    startTime: number;
  }>({
    tracking: false,
    dragging: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    startTime: 0,
  });

  // For 'back' (e.g. ConversationView): LTR slides right (+dx), RTL slides left (-dx).
  // For 'drawer-close' (SideDrawer anchored at start): LTR closes left (-dx), RTL closes right (+dx).
  const sign = direction === 'back' ? (isRtl ? -1 : 1) : isRtl ? 1 : -1;

  const resetPanel = useCallback((animate = true) => {
    const el = panelRef.current;
    const backdrop = backdropRef.current;
    if (el) {
      el.style.transition = animate ? `transform 220ms ${SPRING_EASE}` : 'none';
      el.style.transform = 'translate3d(0, 0, 0)';
      if (animate) {
        window.setTimeout(() => {
          if (!stateRef.current.dragging && panelRef.current === el) {
            el.style.transition = '';
          }
        }, 230);
      }
    }
    if (backdrop) {
      backdrop.style.transition = animate ? `opacity 200ms ${SPRING_EASE}` : 'none';
      backdrop.style.opacity = '';
    }
  }, []);

  const finishDismiss = useCallback(() => {
    const el = panelRef.current;
    const backdrop = backdropRef.current;
    if (!el) {
      onCompleteRef.current();
      return;
    }
    el.style.transition = `transform 185ms ${SPRING_EASE}`;
    el.style.transform = `translate3d(${sign * 100}%, 0, 0)`;
    if (backdrop) {
      backdrop.style.transition = `opacity 185ms ${SPRING_EASE}`;
      backdrop.style.opacity = '0';
    }
    window.setTimeout(() => {
      onCompleteRef.current();
    }, 170);
  }, [sign]);

  const onTouchStart = useCallback(
    (event: React.TouchEvent<HTMLElement>) => {
      if (!enabled) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (shouldIgnoreSwipeTarget(event.target)) return;
      if (edgeOnly) {
        const nearEdge = isRtl
          ? touch.clientX >= window.innerWidth - edgeWidth
          : touch.clientX <= edgeWidth;
        if (!nearEdge) return;
      }
      stateRef.current = {
        tracking: true,
        dragging: false,
        startX: touch.clientX,
        startY: touch.clientY,
        lastX: touch.clientX,
        startTime: performance.now(),
      };
    },
    [edgeOnly, edgeWidth, enabled, isRtl],
  );

  const onTouchMove = useCallback(
    (event: React.TouchEvent<HTMLElement>) => {
      const s = stateRef.current;
      if (!enabled || !s.tracking) return;
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - s.startX;
      const dy = touch.clientY - s.startY;
      s.lastX = touch.clientX;
      const directional = dx * sign;

      if (!s.dragging) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          s.tracking = false;
          return;
        }
        if (directional < -10) {
          s.tracking = false;
          return;
        }
        if (directional > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          s.dragging = true;
          const el = panelRef.current;
          if (el) {
            el.style.transition = 'none';
            el.style.willChange = 'transform';
          }
          if (backdropRef.current) {
            backdropRef.current.style.transition = 'none';
          }
        }
      }

      if (s.dragging) {
        const clamped = Math.max(0, directional);
        const visualX = clamped * sign;
        const el = panelRef.current;
        if (el) {
          el.style.transform = `translate3d(${visualX.toFixed(1)}px, 0, 0)`;
        }
        if (backdropRef.current) {
          const width = el?.clientWidth || window.innerWidth;
          const progress = Math.max(0, Math.min(1, clamped / width));
          backdropRef.current.style.opacity = String(1 - progress * 0.85);
        }
      }
    },
    [enabled, sign],
  );

  const onTouchEnd = useCallback(() => {
    const s = stateRef.current;
    if (!s.tracking && !s.dragging) return;
    const wasDragging = s.dragging;
    const dx = s.lastX - s.startX;
    const directional = dx * sign;
    const elapsed = Math.max(1, performance.now() - s.startTime);
    const velocity = directional / elapsed;
    s.tracking = false;
    s.dragging = false;

    if (!wasDragging) return;
    const width = panelRef.current?.clientWidth || window.innerWidth;
    if (directional > Math.min(110, width * 0.3) || (velocity > 0.45 && directional > 42)) {
      try {
        navigator.vibrate?.(6);
      } catch {
        // ignore unsupported haptics
      }
      finishDismiss();
    } else {
      resetPanel(true);
    }
  }, [finishDismiss, resetPanel, sign]);

  useEffect(() => {
    const el = panelRef.current;
    if (!el || !enabled) return;
    const handleNativeMove = (event: TouchEvent) => {
      if (stateRef.current.dragging) {
        event.preventDefault();
      }
    };
    el.addEventListener('touchmove', handleNativeMove, {passive: false});
    return () => {
      el.removeEventListener('touchmove', handleNativeMove);
    };
  }, [enabled]);

  return {
    panelRef,
    backdropRef,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
  };
}
