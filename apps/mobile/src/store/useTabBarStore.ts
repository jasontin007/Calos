import { create } from 'zustand';

interface TabBarState {
  isMinimized: boolean;
  reportScroll: (scrollY: number) => void;
  expand: () => void;
  reset: () => void;
}

let lastScrollY: number | null = 0;

/**
 * Tracks Option A floating tab bar minimization on vertical list scroll:
 * expands near the top or on scroll-up, minimizes on sustained scroll-down.
 */
export const useTabBarStore = create<TabBarState>((set, get) => ({
  isMinimized: false,

  reportScroll: (rawY: number) => {
    const y = Math.max(0, Number.isFinite(rawY) ? rawY : 0);
    const currentMinimized = get().isMinimized;

    if (y <= 24) {
      lastScrollY = y;
      if (currentMinimized) {
        set({ isMinimized: false });
      }
      return;
    }

    if (lastScrollY === null) {
      lastScrollY = y;
      return;
    }

    const delta = y - lastScrollY;
    if (y > 76 && delta > 10) {
      lastScrollY = y;
      if (!currentMinimized) {
        set({ isMinimized: true });
      }
      return;
    }

    if (delta < -10) {
      lastScrollY = y;
      if (currentMinimized) {
        set({ isMinimized: false });
      }
      return;
    }

    if (Math.abs(delta) > 10) {
      lastScrollY = y;
    }
  },

  expand: () => {
    lastScrollY = null;
    if (get().isMinimized) {
      set({ isMinimized: false });
    }
  },

  reset: () => {
    lastScrollY = 0;
    set({ isMinimized: false });
  },
}));
