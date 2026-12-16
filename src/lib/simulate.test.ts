import { describe, expect, it } from 'vitest';
import routeJson from '../data/route.json';
import assumptionJson from '../data/assumptions.json';
import { simulate } from './simulate';
import type { Assumptions, Scenario, SimulationRoute } from './types';

const route = routeJson as SimulationRoute;
const assumptions = assumptionJson as Assumptions;
const scenario: Scenario = {
  dayType: 'weekday',
  hours: [8],
  scopeId: 'cheongna-core',
  newHeadwayMin: 10,
  overrides: {},
};
const outbound = { ...scenario, stopRange: { fromSeq: 8, toSeq: 9 } };
// PR #7에서 롯데마트·초은고 검산에 필요한 두 행만 발췌한다.
const withTurns: SimulationRoute = {
  ...route,
  turnarounds: [
    { upStopSeq: 8, downStopSeq: 13, upToDownM: 1059, downToUpM: 1992 },
    { upStopSeq: 9, downStopSeq: 12, upToDownM: 965, downToUpM: 1090 },
  ],
};

describe('701번 1차 배차 계산', () => {
  it('청라 중심부 평일 8시의 수요와 CNG 시나리오를 원자료로 검산한다', () => {
    const r = simulate(route, assumptions, scenario);
    // 상행 H0 10.43분 → 10분(0.25회 추가). 같은 순환으로 하행도 6.85 → 7.10회가 되어
    // 8.76분 → 8.45분이 된다(탄력성 −0.22). 상행 3.16682 + 하행 1.09881
    expect(r.addedRiders).toBeCloseTo(4.26564, 5);
    expect(r.carTripsAvoided).toBeCloseTo(4.26564 * 0.33, 5);
    expect(r.addedTrips).toBeCloseTo(0.5);
    expect(r.ridershipChangeRate).toBeCloseTo(4.26564 / 299, 6);
    const km = (1155 + 659 + 652 + 585 + 918 + 1116 + 965 + 1098) / 1000;
    const busKg = (0.25 * km * 38.5 * 56100) / 1e6 / 2.02;
    const carKg = (4.26563676 * 3.544 * 1446.3728 * 23.8 ** -0.5793) / 1000;
    expect(r.addedBusKm).toBeCloseTo(1.787, 6);
    expect(r.addedBusKg).toBeCloseTo(busKg, 8);
    expect(r.avoidedCarKg).toBeCloseTo(carKg * 0.33, 8);
    expect(r.netKg).toBeCloseTo(busKg - carKg * 0.33, 8);
    expect(r.afterKg! - r.baselineKg!).toBeCloseTo(r.netKg!, 8);
    expect(r.breakEvenRatio).toBeCloseTo(busKg / carKg, 8);
    expect(r.breakEvenOver100).toBe(false);
    for (const shiftRatio of [0, r.breakEvenRatio!, 1]) {
      const result = simulate(route, assumptions, { ...scenario, overrides: { shiftRatio } });
      expect(result.reducedKg).toBeCloseTo(carKg * shiftRatio - busKg, 8);
      expect(result.breakEvenRatio).toBe(r.breakEvenRatio);
    }
  });

  it('24시간을 중복 없이 분류하고 중형 휘발유 저속식의 상한을 제외한다', () => {
    const a = structuredClone(assumptions);
    const periods = a.carSpeedHours.value!;
    expect(
      Object.values(periods)
        .flat()
        .sort((x, y) => x - y),
    ).toEqual(Array.from({ length: 24 }, (_, i) => i));
    expect(periods.amPeak).toEqual([7, 8]);
    expect(periods.offPeak).toEqual([11, 12, 13, 14]);
    expect(periods.pmPeak).toEqual([18, 19]);
    a.carSpeedKmh.value!.amPeak = 65.4;
    expect(simulate(route, a, scenario).avoidedCarKg).toBeNull();
    a.carSpeedKmh.value!.amPeak = 65.39;
    expect(simulate(route, a, scenario).avoidedCarKg).toBeGreaterThan(0);
  });

  it('연료·계수·회차 자료가 없으면 영향을 받은 단계만 미산출이다', () => {
    const a = structuredClone(assumptions);
    for (const partial of [
      { ...route, vehicleFuel: null },
      { ...route, turnarounds: [] },
    ]) {
      const r = simulate(partial, a, scenario);
      expect(r.addedBusKg).toBeNull();
      expect(r.avoidedCarKg).toBeGreaterThan(0);
      expect(r.breakEvenRatio).toBeNull();
    }
    a.carEmissionFactor.value = null;
    expect(simulate(route, a, scenario).addedBusKg).toBeGreaterThan(0);
    a.busEmissionFactor.value = null;
    const missing = simulate(route, a, scenario);
    expect(missing.avoidedCarKg).toBeNull();
    expect(missing.addedBusKg).toBeNull();
    expect(missing.netKg).toBeNull();
    expect(missing.addedRiders).toBeCloseTo(4.26564, 5);
  });

  it('한 방향만 영업하는 추가편의 공차 복귀와 양 끝 연결 거리를 한 번씩 센다', () => {
    const r = simulate(route, assumptions, outbound);
    expect(r.breakEvenRatio).toBeCloseTo(1.44192946, 7);
    expect(r.breakEvenOver100).toBe(true);
    expect(r.addedTrips).toBe(1);
    expect(r.addedBusKm).toBeCloseTo((652 + 965 + 585 + 1992) / 1000);
    expect(r.addedRiders).toBeCloseTo(3.80569, 5);
    expect(r.carTripsAvoided).toBeCloseTo(1.25588, 5);
    const reverse = simulate(withTurns, assumptions, {
      ...scenario,
      newHeadwayMin: 8,
      stopRange: { fromSeq: 12, toSeq: 13 },
    });
    expect(reverse.addedBusKm).toBeCloseTo((7.5 - 6.85) * 4.194);
  });

  it('양방향 영업에서는 같은 순환을 두 번 세지 않고, 순환마다 두 방향 모두 영업한다', () => {
    const pair = {
      ...withTurns,
      scopes: [{ id: 'pair', label: '롯데마트↔초은고', segmentIdx: [7, 11], turnaroundM: null }],
    };
    const s = { ...scenario, scopeId: 'pair', newHeadwayMin: 8 };
    const both = simulate(pair, assumptions, s);
    const up = simulate(pair, assumptions, { ...s, stopRange: { fromSeq: 8, toSeq: 9 } });
    const down = simulate(pair, assumptions, { ...s, stopRange: { fromSeq: 12, toSeq: 13 } });
    expect(both.addedBusKm).toBeCloseTo(2.5 * 4.194);
    expect(both.addedTrips).toBeCloseTo(2.5 * 2);
    // 하행은 목표(0.65회)보다 많은 2.5회가 늘어나므로 하행만 고른 경우보다 승차가 더 는다
    expect(up.addedTrips).toBeCloseTo(2.5);
    expect(both.addedRiders).toBeGreaterThan(up.addedRiders! + down.addedRiders!);
  });

  it('검산용 계수로 8단계 부호, 단위, 전환율에 독립적인 손익분기를 확인한다', () => {
    // 단위 검산 전용 수치. 실제 701번 가정 파일에는 저장하지 않는다.
    const a = structuredClone(assumptions);
    a.busEmissionFactor.value = { form: 'constant', gPerKm: 1000, fuel: 'cng' };
    a.carEmissionFactor.value = { form: 'constant', gPerKm: 200 };
    const bus = { ...withTurns, vehicleFuel: 'cng' as const };
    const r = simulate(bus, a, outbound);
    const carAt100 = 3.8056925996204938 * 3.544 * 0.2;
    expect(r.addedBusKg).toBeCloseTo(4.194);
    expect(r.currentBusKg).toBeCloseTo(5 * 0.652);
    expect(r.avoidedCarKg).toBeCloseTo(carAt100 * 0.33);
    expect(r.netKg).toBeCloseTo(4.194 - carAt100 * 0.33);
    expect(r.reducedKg).toBeCloseTo(r.baselineKg! - r.afterKg!);
    expect(r.breakEvenRatio).toBeCloseTo(4.194 / carAt100);
    expect(r.breakEvenOver100).toBe(true);
    const zero = simulate(bus, a, { ...outbound, overrides: { shiftRatio: 0 } });
    expect(zero.avoidedCarKg).toBe(0);
    expect(zero.breakEvenRatio).toBe(r.breakEvenRatio);
  });

  it('속도별 계수에는 연료·회차 속도·시간대가 필요하고, 각 결측은 해당 단계에만 영향을 준다', () => {
    const a = structuredClone(assumptions);
    a.busEmissionFactor.value = {
      form: 'formula',
      fuel: 'cng',
      formula: { expression: 'a*V^b', coefficients: { a: 100, b: 1 }, minKmh: 1, maxKmh: 50 },
    };
    a.carEmissionFactor.value = {
      form: 'table',
      table: [{ minKmh: 20, maxKmh: 25, gPerKm: 200 }],
    };
    const bus = { ...withTurns, vehicleFuel: 'cng' as const };
    a.carSpeedHours.value = null;
    const missing = simulate(bus, a, outbound);
    expect(missing.currentBusKg).toBeCloseTo(5 * 0.652 * 1.47);
    expect(missing.addedBusKg).toBeNull();
    expect(missing.avoidedCarKg).toBeNull();
    a.carSpeedHours.value = { amPeak: [8], offPeak: [], pmPeak: [] };
    const measured = {
      ...bus,
      turnarounds: bus.turnarounds!.map((t) => ({
        ...t,
        upToDownSpeedKmh: 10,
        downToUpSpeedKmh: 20,
      })),
    };
    const r = simulate(measured, a, outbound);
    expect(r.addedBusKg).toBeCloseTo(0.652 * 1.47 + 0.585 * 1.77 + 0.965 + 1.992 * 2);
    expect(r.avoidedCarKg).toBeCloseTo(r.carTripsAvoided! * 3.544 * 0.2);
    expect(simulate({ ...measured, vehicleFuel: 'diesel' }, a, outbound).addedBusKg).toBeNull();
  });

  it('증차가 없으면 증분은 0이며 손익분기 비율은 정의되지 않는다', () => {
    const r = simulate(route, assumptions, { ...scenario, newHeadwayMin: 20 });
    expect(r.addedBusKm).toBe(0);
    expect(r.netKg).toBe(0);
    expect(r.breakEvenRatio).toBeNull();
  });

  it('승차 관측이 누락되어도 독립적인 추가 운행거리는 계산한다', () => {
    const partial = {
      ...withTurns,
      hourlyBoardings: withTurns.hourlyBoardings.filter((row) => row.stopSeq !== 8),
    };
    const r = simulate(partial, assumptions, outbound);
    expect(r.addedRiders).toBeNull();
    expect(r.addedBusKm).toBeCloseTo(4.194);
  });

  it('옛 입력에 날씨가 남아 있어도 결과가 같고, 현재 가정에는 날씨 항목이 없다', () => {
    const legacy = { ...outbound, weather: 'hot' };
    expect(assumptions).not.toHaveProperty('weatherEffect');
    expect(simulate(withTurns, assumptions, legacy)).toEqual(
      simulate(withTurns, assumptions, outbound),
    );
  });

  it('승차 0건·운행 0회도 관측값이라 미산출로 만들지 않는다', () => {
    // 평일 9시: 베어즈베스트골프장·가정(루원시티)역 승차가 0건이다
    const at9 = simulate(route, assumptions, {
      ...scenario,
      hours: [9],
      scopeId: 'all',
      newHeadwayMin: 8,
    });
    expect(at9.reducedKg).not.toBeNull();
    // 평일 1시: 일부 구간만 운행해 나머지 구간은 운행 0회다
    const at1 = simulate(route, assumptions, { ...scenario, hours: [1], scopeId: 'all' });
    expect(at1.currentBusKg).not.toBeNull();
  });

  it('새 승객이 0명인데 버스를 늘리면 손익분기는 100%를 넘는다', () => {
    const noRiders = structuredClone(route);
    noRiders.hourlyBoardings = noRiders.hourlyBoardings.map((b) => ({ ...b, boardings: 0 }));
    const r = simulate(noRiders, assumptions, scenario);
    expect(r.addedBusKg).toBeGreaterThan(0);
    expect(r.breakEvenRatio).toBeNull();
    expect(r.breakEvenOver100).toBe(true);
  });

  it('늘리는 버스만 전기·수소버스로 바꾸면 추가 버스 배출만 바뀌고 기존 운행은 CNG 그대로다', () => {
    const s = { ...scenario, scopeId: 'all', newHeadwayMin: 8 };
    const cng = simulate(route, assumptions, s);
    // 태동 확정값: 전기 0.4173 × 1,000 ÷ 0.7, 수소(그레이) 11.39 × 1,000 ÷ 16.25
    for (const [fuel, g] of [
      ['electric', (0.4173 * 1000) / 0.7],
      ['hydrogen', (11.39 * 1000) / 16.25],
    ] as const) {
      const r = simulate(route, assumptions, { ...s, addedBusFuel: fuel });
      expect(r.addedBusKg).toBeCloseTo((cng.addedBusKm! * g) / 1000, 8);
      expect(r.currentBusKg).toBe(cng.currentBusKg);
      expect(r.avoidedCarKg).toBe(cng.avoidedCarKg);
      expect(r.breakEvenRatio! / cng.breakEvenRatio!).toBeCloseTo(g / 1069.2326732673266, 8);
    }
    expect(assumptions.electricBusEmissionFactor.value!.gPerKm).toBeCloseTo(596.14, 2);
    expect(assumptions.hydrogenBusEmissionFactor.value!.gPerKm).toBeCloseTo(700.92, 2);
    const missing = structuredClone(assumptions);
    missing.electricBusEmissionFactor.value = null;
    missing.hydrogenBusEmissionFactor.value = null;
    expect(simulate(route, missing, { ...s, addedBusFuel: 'electric' }).addedBusKg).toBeNull();
    expect(simulate(route, missing, { ...s, addedBusFuel: 'hydrogen' }).addedBusKg).toBeNull();
  });
});
