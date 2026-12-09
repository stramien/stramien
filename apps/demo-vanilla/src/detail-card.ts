import type { BadgeTone } from '@stramien/core';
import {
  type Employee,
  formatPercent,
  formatRating,
  formatSalary,
  STATUS_TONES,
} from './demo-data';

/**
 * Creates an element with inline styles and optional text. Row values only
 * ever go through `textContent`, never `innerHTML`, so markup typed into an
 * editable cell shows as text instead of running.
 */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  css: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (css) node.style.cssText = css;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SECONDARY = 'var(--st-text-secondary,#64748b)';

/** One labelled figure in the stats row of the card. */
function stat(label: string, value: string): HTMLDivElement {
  const box = el('div', 'display:flex;flex-direction:column;gap:2px;');
  box.append(
    el('span', `font-size:11px;text-transform:uppercase;color:${SECONDARY};`, label),
    el('span', 'font-size:13.5px;font-weight:600;', value),
  );
  return box;
}

/**
 * Builds the master-detail card for one employee (without the trend chart,
 * which the caller appends). Built with `createElement` and `textContent`
 * so it is a safe pattern to copy into your own detail renderers.
 * @param tone Badge tone of the status pill; defaults to the status's `STATUS_TONES` entry.
 */
export function buildDetailCard(
  emp: Employee,
  tone: BadgeTone = STATUS_TONES[emp.status] ?? 'neutral',
): HTMLDivElement {
  const totalComp = Math.round(emp.salary * (1 + emp.bonusPct / 100));
  const card = el('div', 'display:flex;flex-direction:column;gap:8px;');

  const header = el(
    'div',
    'display:flex;align-items:center;justify-content:space-between;gap:12px;',
  );
  const title = el('div', '');
  title.append(
    el('strong', '', emp.name),
    el(
      'span',
      `color:${SECONDARY};font-size:13px;`,
      ` · ${emp.role} (${emp.department} / ${emp.team} · ${emp.level})`,
    ),
  );
  // The built-in badge takes its colours from the theme, so it works in dark themes too
  const badge = el('span', '', emp.status);
  badge.className = 'st-badge';
  badge.dataset.tone = tone;
  header.append(title, badge);

  const notes = el(
    'p',
    'margin:0;font-size:13px;color:var(--st-text-secondary,#475569);',
    emp.notes,
  );

  const stats = el(
    'div',
    'display:flex;flex-wrap:wrap;gap:20px;padding-top:6px;border-top:1px solid var(--st-border-color,#e2e8f0);',
  );
  stats.append(
    stat('Base Salary', formatSalary(emp.salary)),
    stat(`Bonus (${emp.bonusPct}%)`, formatSalary(Math.round((emp.salary * emp.bonusPct) / 100))),
    stat('Total Comp', formatSalary(totalComp)),
    stat(
      'Rating / Capacity',
      `${formatRating(emp.performance)} · ${formatPercent(emp.utilization)}`,
    ),
    stat('Manager', emp.manager),
    stat('Office', `${emp.location} (${emp.region} · ${emp.workMode})`),
    stat('Hired', emp.hiredAt),
    stat('Email', emp.email),
  );

  card.append(header, notes, stats);
  return card;
}
