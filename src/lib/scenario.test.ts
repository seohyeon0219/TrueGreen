import { describe, expect, it } from 'vitest';
import route from '../data/route.json';
import assumptions from '../data/assumptions.json';
import { simulate } from './simulate';
import type { Assumptions, RouteData, SimulationRoute } from './types';
import { clampHeadway, currentHeadways, headwayRange, toScenario } from './scenario';

const data = route as RouteData;
const a = assumptions as Assumptions;

describe('currentHeadways', () => {
  it('청라 중심부 평일 08시는 양방향 배차를 60 ÷ 운행횟수로 구한다', () => {
    const h = currentHeadways(data, 'weekday', 8, 'cheongna-core');
    expect(h.map((d) => d.dir)).toEqual(['up', 'down']);
    for (const d of h) {
      expect(d.trips).toBeGreaterThan(0);
      expect(d.headwayMin).toBeCloseTo(60 / d.trips!, 9);
    }
  });

  it('운행 기록이 없는 시간은 null', () => {
    const h = currentHeadways(data, 'weekday', 2, 'all');
    expect(h.every((d) => d.headwayMin === null)).toBe(true);
    expect(headwayRange(a, h)).toMatchObject({ max: null, locked: true });
  });

  it('없는 구간 id는 빈 목록', () => {
    expect(currentHeadways(data, 'weekday', 8, 'nope')).toEqual([]);
  });
});

describe('headwayRange · clampHeadway', () => {
  const range = { min: 8, max: 10.43, locked: false };

  it('하한은 assumptions의 floorMin, 상한은 가장 긴 현재 배차', () => {
    const r = headwayRange(a, [
      { dir: 'up', trips: 6, headwayMin: 10 },
      { dir: 'down', trips: 5, headwayMin: 12 },
    ]);
    expect(r).toEqual({ min: 8, max: 12, locked: false });
  });

  it('이미 하한 이하로 운행하면 잠근다', () => {
    const r = headwayRange(a, [{ dir: 'up', trips: 10, headwayMin: 6 }]);
    expect(r.locked).toBe(true);
    expect(clampHeadway(5, r)).toBe(6);
  });

  it('범위 밖 값은 끝으로, 상한 근처는 상한 그대로', () => {
    expect(clampHeadway(3, range)).toBe(8);
    expect(clampHeadway(99, range)).toBe(10.43);
    expect(clampHeadway(10.4, range)).toBe(10.43);
    expect(clampHeadway(9.27, range)).toBe(9.3);
  });
});

describe('초기 화면 시나리오', () => {
  it('목표 배차를 지금 배차로 두면 추가 승차가 0이다', () => {
    const range = headwayRange(a, currentHeadways(data, 'weekday', 8, 'cheongna-core'));
    const result = simulate(
      route as SimulationRoute,
      a,
      toScenario({
        dayType: 'weekday',
        hour: 8,
        scopeId: 'cheongna-core',
        newHeadwayMin: range.max!,
        shiftRatio: a.shiftRatio.slider.default,
      }),
    );
    expect(result.addedRiders).toBe(0);
  });

  it('배차를 줄이면 추가 승차가 늘고, 전환율을 올리면 회피 운행이 늘어난다', () => {
    const base = {
      dayType: 'weekday' as const,
      hour: 8,
      scopeId: 'cheongna-core',
      newHeadwayMin: 8,
    };
    const low = simulate(route as SimulationRoute, a, toScenario({ ...base, shiftRatio: 0.33 }));
    const high = simulate(route as SimulationRoute, a, toScenario({ ...base, shiftRatio: 0.5 }));
    expect(low.addedRiders).toBeGreaterThan(0);
    expect(high.carTripsAvoided!).toBeGreaterThan(low.carTripsAvoided!);
  });
});
