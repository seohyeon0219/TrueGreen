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
  it('청라 중심부의 평일 8시 수요를 재현하고 탄소 결측을 보존한다', () => {
    const r = simulate(route, assumptions, scenario);
    expect(r.addedRiders).toBeCloseTo(3.16682, 5);
    expect(r.carTripsAvoided).toBeCloseTo(1.04505, 5);
    expect(r.addedTrips).toBeCloseTo(0.25);
    expect(r.ridershipChangeRate).toBeCloseTo(3.16682 / 299, 6);
    expect(r.addedBusKg).toBeNull();
    expect(r.avoidedCarKg).toBeNull();
    expect(r.breakEvenRatio).toBeNull();
  });

  it('한 방향만 영업하는 추가편의 공차 복귀와 양 끝 연결 거리를 한 번씩 센다', () => {
    const r = simulate(withTurns, assumptions, outbound);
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

  it('양방향 영업에서는 같은 순환을 두 번 세지 않고 증가 승차는 방향별로 합산한다', () => {
    const pair = {
      ...withTurns,
      scopes: [{ id: 'pair', label: '롯데마트↔초은고', segmentIdx: [7, 11], turnaroundM: null }],
    };
    const s = { ...scenario, scopeId: 'pair', newHeadwayMin: 8 };
    const both = simulate(pair, assumptions, s);
    const up = simulate(pair, assumptions, { ...s, stopRange: { fromSeq: 8, toSeq: 9 } });
    const down = simulate(pair, assumptions, { ...s, stopRange: { fromSeq: 12, toSeq: 13 } });
    expect(both.addedBusKm).toBeCloseTo(2.5 * 4.194);
    expect(both.addedTrips).toBeCloseTo(2.5 + 0.65);
    expect(both.addedRiders).toBeCloseTo(up.addedRiders! + down.addedRiders!);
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
});
