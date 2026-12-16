import { describe, expect, it } from 'vitest';
import routeJson from '../data/route.json';
import assumptionJson from '../data/assumptions.json';
import { simulate } from './simulate';
import { breakEvenAt, breakEvenLine, reducedAt } from './breakeven';
import type { Assumptions, Scenario, SimulationRoute } from './types';

const route = routeJson as SimulationRoute;
const a = assumptionJson as Assumptions;
const scenario: Scenario = {
  dayType: 'weekday',
  hours: [18],
  scopeId: 'all',
  newHeadwayMin: 8,
  overrides: { shiftRatio: 0.33 },
};

describe('손익분기 직선', () => {
  it('직선 위의 값이 simulate 결과와 같다', () => {
    for (const fuel of ['cng', 'electric', 'hydrogen'] as const) {
      const line = breakEvenLine(route, a, scenario, fuel)!;
      for (const s of [0, 0.33, 0.7, 1]) {
        const r = simulate(route, a, {
          ...scenario,
          addedBusFuel: fuel,
          overrides: { shiftRatio: s },
        });
        expect(reducedAt(line, s)).toBeCloseTo(r.reducedKg!, 8);
      }
      const r = simulate(route, a, { ...scenario, addedBusFuel: fuel });
      expect(breakEvenAt(line)).toBeCloseTo(r.breakEvenRatio!, 8);
    }
  });

  it('늘린 운행이 없으면 직선을 그리지 않는다', () => {
    expect(breakEvenLine(route, a, { ...scenario, newHeadwayMin: 60 }, 'cng')).toBeNull();
  });

  it('새 승객이 0명이면 결과 카드처럼 100% 초과로 본다', () => {
    const r = simulate(route, a, {
      dayType: 'weekday',
      hours: [4],
      scopeId: 'all',
      newHeadwayMin: 8,
      overrides: { shiftRatio: 0.33 },
      stopRange: { fromSeq: 2, toSeq: 3 },
    });
    expect(r.addedRiders).toBe(0);
    expect(r.breakEvenOver100).toBe(true);
    const line = breakEvenLine(
      route,
      a,
      {
        dayType: 'weekday',
        hours: [4],
        scopeId: 'all',
        newHeadwayMin: 8,
        overrides: { shiftRatio: 0.33 },
        stopRange: { fromSeq: 2, toSeq: 3 },
      },
      'cng',
    )!;
    expect(breakEvenAt(line)).toBe(Number.POSITIVE_INFINITY);
  });
});
