// 손익분기 차트용 도우미. 순감축량은 전환율 s에 대해 직선이다.
//   순감축(s) = 회피 승용차 CO₂(100% 전환) × s − 늘린 버스 CO₂
// simulate()를 전환율 100%로 한 번 돌려 두 값을 얻는다.
import { simulate } from './simulate';
import type { AddedBusFuel, Assumptions, Scenario, SimulationRoute } from './types';

export type BreakEvenLine = {
  fuel: AddedBusFuel;
  busKg: number; // 늘린 버스 CO₂ (전환율과 무관)
  carAt100Kg: number; // 새 승객이 모두 운전에서 옮겨 왔을 때 줄어드는 승용차 CO₂
};

export function breakEvenLine(
  route: SimulationRoute,
  a: Assumptions,
  scenario: Scenario,
  fuel: AddedBusFuel,
): BreakEvenLine | null {
  try {
    const r = simulate(route, a, {
      ...scenario,
      addedBusFuel: fuel,
      overrides: { ...scenario.overrides, shiftRatio: 1 },
    });
    if (r.addedBusKg === null || r.avoidedCarKg === null || !r.addedTrips) return null;
    return { fuel, busKg: r.addedBusKg, carAt100Kg: r.avoidedCarKg };
  } catch {
    return null;
  }
}

/** 전환율 s(0~1)일 때 순감축량 (양수 = 감축) */
export const reducedAt = (line: BreakEvenLine, s: number) => line.carAt100Kg * s - line.busKg;

/**
 * 순감축이 0이 되는 전환율. 새 승객이 0명인데 버스를 늘렸으면 어떤 전환율로도 못 메우므로
 * Infinity(화면에서 "100% 초과")를 돌려준다. 결과 카드의 breakEvenOver100과 같은 판단이다.
 */
export const breakEvenAt = (line: BreakEvenLine) =>
  line.carAt100Kg > 0
    ? line.busKg / line.carAt100Kg
    : line.busKg > 0
      ? Number.POSITIVE_INFINITY
      : null;
