import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { DEFAULT_SEA_LEVEL } from '@scene/Environment/seaState';

export type ActivePanel = 'component' | 'systems' | 'tour' | null;

export type RenderQuality = 'high' | 'low';

const QUALITY_STORAGE_KEY = 'rvv-quality';

// Touch-first devices (phones, tablets) default to low quality — mobile
// GPUs and thermals struggle with the full particle and tessellation load.
// A choice the user has saved always wins.
function defaultQuality(): RenderQuality {
  const touch =
    typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  return touch ? 'low' : 'high';
}

// Read once at module init; localStorage can throw in private/locked-down
// browsing modes, so failures fall back to the device default
function loadStoredQuality(): RenderQuality {
  try {
    const stored = localStorage.getItem(QUALITY_STORAGE_KEY);
    if (stored === 'low' || stored === 'high') return stored;
  } catch {
    /* fall through */
  }
  return defaultQuality();
}

/** Matches Tailwind's `md` breakpoint, below which the sidebar is a drawer. */
const MOBILE_MAX_WIDTH = 767;

function isSmallScreen(): boolean {
  return typeof window !== 'undefined' && window.innerWidth <= MOBILE_MAX_WIDTH;
}

interface UIState {
  activePanel: ActivePanel;
  sidebarExpanded: boolean;
  isLoading: boolean;
  loadingProgress: number;
  /** Underwater ambience mute (audio only plays underwater). */
  audioMuted: boolean;
  /**
   * Render quality — 'low' caps the pixel ratio at 1.5, coarsens the ocean
   * and seafloor grids, halves particle and spray counts, and draws
   * whitecaps out to 500 m instead of 1.5 km.
   */
  quality: RenderQuality;
  /** Performance overlay (fps, frame time, draw calls); `?stats` opens it. */
  statsVisible: boolean;
  /** Sea-state slider position, 0 (calm) – 1 (very rough); see seaState.ts. */
  seaLevel: number;
}

interface UIActions {
  openPanel: (panel: NonNullable<ActivePanel>) => void;
  closePanel: () => void;
  toggleSidebar: () => void;
  setSidebarExpanded: (expanded: boolean) => void;
  setLoading: (loading: boolean) => void;
  setLoadingProgress: (progress: number) => void;
  toggleAudioMuted: () => void;
  toggleQuality: () => void;
  toggleStats: () => void;
  setSeaLevel: (level: number) => void;
}

// subscribeWithSelector: useUnderwaterAudio subscribes to audioMuted without
// re-rendering (same pattern as scene.store)
export const useUIStore = create<UIState & UIActions>()(
  subscribeWithSelector((set) => ({
  activePanel: null,
  // On phones the sidebar is a drawer that would cover the ship on first
  // load — start it closed. Desktop always shows it and ignores this flag.
  sidebarExpanded: !isSmallScreen(),
  isLoading: true,
  loadingProgress: 0,
  audioMuted: false,
  quality: loadStoredQuality(),
  statsVisible:
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('stats'),
  seaLevel: DEFAULT_SEA_LEVEL,

  openPanel: (panel) => set({ activePanel: panel }),

  closePanel: () => set({ activePanel: null }),

  toggleSidebar: () => set((s) => ({ sidebarExpanded: !s.sidebarExpanded })),

  setSidebarExpanded: (expanded) => set({ sidebarExpanded: expanded }),

  setLoading: (loading) => set({ isLoading: loading }),

  setLoadingProgress: (progress) => set({ loadingProgress: progress }),

  toggleAudioMuted: () => set((s) => ({ audioMuted: !s.audioMuted })),

  toggleQuality: () =>
    set((s) => {
      const quality: RenderQuality = s.quality === 'high' ? 'low' : 'high';
      try {
        localStorage.setItem(QUALITY_STORAGE_KEY, quality);
      } catch {
        /* private mode — preference just won't persist */
      }
      return { quality };
    }),

  toggleStats: () => set((s) => ({ statsVisible: !s.statsVisible })),

  setSeaLevel: (level) => set({ seaLevel: Math.min(1, Math.max(0, level)) }),
  })),
);
