import { describe, expect, it } from 'vitest';
import type { Employee } from '../../../apps/demo-vanilla/src/demo-data';
import { buildDetailCard } from '../../../apps/demo-vanilla/src/detail-card';

const PAYLOAD = '<img src=x onerror=alert(1)>';

function employee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: 1,
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    department: 'Engineering',
    team: 'Platform',
    role: 'Staff Engineer',
    level: 'L6',
    manager: 'Grace Hopper',
    region: 'EMEA',
    location: 'London',
    status: 'Active',
    workMode: 'Hybrid',
    performance: 4.2,
    utilization: 87,
    projects: 3,
    quarterlyTrend: [1, 2, 3, 4, 5, 6, 7, 8],
    certified: true,
    salary: 100000,
    bonusPct: 10,
    yoyDelta: 2,
    totalComp: 110000,
    hiredAt: '2020-01-01',
    lastActiveAt: 0,
    notes: 'Leads the grid rewrite.',
    ...overrides,
  } as Employee;
}

const COLORS = { bg: '#dcfce7', fg: '#166534' };

describe('vanilla demo detail card (C8)', () => {
  it('renders the employee fields', () => {
    const card = buildDetailCard(employee(), COLORS);
    const text = card.textContent ?? '';
    expect(card.querySelector('strong')?.textContent).toBe('Ada Lovelace');
    for (const part of [
      'Staff Engineer (Engineering / Platform · L6)',
      'Active',
      'Leads the grid rewrite.',
      'Base Salary',
      '$100,000',
      'Bonus (10%)',
      '$10,000',
      'Total Comp',
      '$110,000',
      '4.2 ★ · 87%',
      'Grace Hopper',
      'London (EMEA · Hybrid)',
      '2020-01-01',
      'ada@example.com',
    ]) {
      expect(text).toContain(part);
    }
  });

  it('shows markup typed into editable fields as literal text', () => {
    const card = buildDetailCard(
      employee({ name: PAYLOAD, notes: PAYLOAD, role: PAYLOAD, manager: PAYLOAD, email: PAYLOAD }),
      COLORS,
    );
    expect(card.querySelector('img')).toBeNull();
    expect(card.querySelector('[onerror]')).toBeNull();
    expect(card.querySelector('strong')?.textContent).toBe(PAYLOAD);
    expect(card.querySelector('p')?.textContent).toBe(PAYLOAD);
    expect(card.textContent?.split(PAYLOAD).length).toBe(6);
  });

  it('applies the status colors as styles', () => {
    const card = buildDetailCard(employee({ status: 'Remote' }), { bg: '#dbeafe', fg: '#1e40af' });
    const badge = Array.from(card.querySelectorAll('span')).find((s) => s.textContent === 'Remote');
    expect(badge?.style.background).toBe('rgb(219, 234, 254)');
    expect(badge?.style.color).toBe('rgb(30, 64, 175)');
  });
});
