import { Chart, ChartConfiguration, registerables } from 'chart.js';
import { fmtCompact, fmtMoney } from '../../core/utils/format';

Chart.register(...registerables);

/** Data colours — the same in both themes. Axis / legend / tooltip colours come from the theme (see themeColors). */
export const PALETTE = {
  income: '#4caf50',
  expense: '#e57373',
  balance: '#c8a84b',
  series: ['#4caf50', '#c8a84b', '#42a5f5', '#ab47bc', '#ef5350', '#ffa726', '#26c6da', '#9ccc65', '#ec407a', '#78909c'],
};

const font = { family: 'Cairo', size: 11 };

/** Chart chrome colours of the current theme, read from the CSS tokens in styles.scss (--chart-*). */
export function themeColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    grid: v('--chart-grid', 'rgba(255,255,255,.05)'),
    tick: v('--chart-tick', '#7d9c8a'),
    legend: v('--chart-legend', '#a5c8b0'),
    tooltipBg: v('--chart-tooltip-bg', 'rgba(9,20,38,.95)'),
    tooltipTitle: v('--chart-tooltip-title', '#c8a84b'),
    tooltipText: v('--chart-tooltip-text', '#e8f5e9'),
    border: v('--border', 'rgba(200,168,75,.3)'),
  };
}

function tooltip() {
  const t = themeColors();
  return {
    backgroundColor: t.tooltipBg,
    borderColor: t.border,
    borderWidth: 1,
    titleColor: t.tooltipTitle,
    bodyColor: t.tooltipText,
    padding: 10,
    titleFont: font,
    bodyFont: font,
    rtl: true,
    textDirection: 'rtl' as const,
  };
}

/**
 * Re-colours every chart on screen after a theme switch (axes, grid, legend, tooltip) without rebuilding it.
 * Called by ThemeService.
 */
export function applyChartTheme() {
  const t = themeColors();
  Object.values(Chart.instances).forEach((chart: any) => {
    const o = chart.options;
    Object.entries(o.scales ?? {}).forEach(([id, scale]: [string, any]) => {
      if (scale.ticks && id !== 'y1') scale.ticks.color = t.tick;          // y1 keeps its gold balance colour
      if (scale.grid && scale.grid.display !== false) scale.grid.color = t.grid;
    });
    if (o.plugins?.legend?.labels) o.plugins.legend.labels.color = t.legend;
    if (o.plugins?.tooltip) Object.assign(o.plugins.tooltip, {
      backgroundColor: t.tooltipBg, borderColor: t.border, titleColor: t.tooltipTitle, bodyColor: t.tooltipText,
    });
    chart.update('none');
  });
}

/** Bar + line chart options with money axes. */
export function moneyChartOptions(opts: { secondaryAxis?: boolean; stacked?: boolean } = {}): ChartConfiguration['options'] {
  const t = themeColors();
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: 'index' },
    plugins: {
      legend: { rtl: true, labels: { color: t.legend, font, padding: 14, boxWidth: 12 } },
      tooltip: { ...tooltip(), callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmtMoney(+ctx.parsed.y)}` } },
    },
    scales: {
      x: { stacked: opts.stacked, ticks: { color: t.tick, font }, grid: { color: t.grid } },
      y: { stacked: opts.stacked, ticks: { color: t.tick, font, callback: v => fmtCompact(+v) }, grid: { color: t.grid } },
      ...(opts.secondaryAxis ? {
        y1: { position: 'left' as const, ticks: { color: PALETTE.balance, font, callback: (v: any) => fmtCompact(+v) }, grid: { display: false } },
      } : {}),
    },
  };
}

export function doughnutOptions(): ChartConfiguration<'doughnut'>['options'] {
  const t = themeColors();
  return {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '64%',
    plugins: {
      legend: { position: 'right', rtl: true, labels: { color: t.legend, font: { ...font, size: 10 }, padding: 8, boxWidth: 10 } },
      tooltip: { ...tooltip(), callbacks: { label: ctx => ` ${ctx.label}: ${fmtMoney(+ctx.parsed)}` } },
    },
  };
}

/** Destroys a previous chart instance and renders a new one on the canvas. */
export function renderChart(canvas: HTMLCanvasElement | undefined, previous: Chart | null, config: ChartConfiguration): Chart | null {
  previous?.destroy();
  if (!canvas) return null;
  return new Chart(canvas, config);
}
