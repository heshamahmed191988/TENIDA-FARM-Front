import { Injectable, signal } from '@angular/core';
import { applyChartTheme } from '../../shared/charts/chart-theme';

export type Theme = 'dark' | 'light';

/** Per-browser key — also read by the inline script in index.html, keep both in sync. */
export const THEME_STORAGE_KEY = 'tenida-theme';

/**
 * Light / dark theme. The choice is stored per browser; without a stored choice the device setting
 * (prefers-color-scheme) is used. The theme is applied as <html data-theme="…"> — all colours come from the
 * CSS tokens in styles.scss, so components need no theme logic. index.html applies the stored theme before
 * Angular starts to avoid a flash of the wrong theme.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly theme = signal<Theme>(this.initial());

  constructor() {
    this.apply(this.theme());
    // follow the device setting live, as long as the user hasn't picked a theme
    window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', e => {
      if (!this.stored()) this.set(e.matches ? 'light' : 'dark', false);
    });
  }

  toggle() { this.set(this.theme() === 'dark' ? 'light' : 'dark'); }

  set(theme: Theme, remember = true) {
    this.theme.set(theme);
    if (remember) { try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* private mode */ } }
    this.apply(theme);
  }

  private apply(theme: Theme) {
    document.documentElement.setAttribute('data-theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f2f5f1' : '#0a1628');
    // charts read their colours from the tokens — recolour the ones already on screen
    queueMicrotask(() => applyChartTheme());
  }

  private stored(): Theme | null {
    try {
      const v = localStorage.getItem(THEME_STORAGE_KEY);
      return v === 'light' || v === 'dark' ? v : null;
    } catch { return null; }
  }

  private initial(): Theme {
    return this.stored() ?? (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  }
}
