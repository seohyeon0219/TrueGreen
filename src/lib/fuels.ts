// 증차 버스 연료별 이름과 배출계수 위치. 기존 운행은 항상 busEmissionFactor(CNG)를 쓴다.
import type { AddedBusFuel, Assumptions } from './types';

export const ADDED_BUS_FUELS: AddedBusFuel[] = ['cng', 'electric', 'hydrogen'];

export const FUEL_LABEL: Record<AddedBusFuel, string> = {
  cng: 'CNG',
  electric: '전기',
  hydrogen: '수소',
};

/** 증차 연료의 배출계수 항목. CNG는 기존 운행과 같은 항목이다 */
export function addedBusFactor(a: Assumptions, fuel: AddedBusFuel) {
  return fuel === 'electric'
    ? a.electricBusEmissionFactor
    : fuel === 'hydrogen'
      ? a.hydrogenBusEmissionFactor
      : a.busEmissionFactor;
}

/** 화면에 보여 줄 계수 산식. 값과 출처는 assumptions.json의 note·source에 있다 */
export const FACTOR_FORMULA: Record<AddedBusFuel, string> = {
  cng: '38.5 MJ/Nm³ × 56,100 kgCO₂/TJ ÷ 1,000 ÷ 2.02 km/Nm³',
  electric: '0.4173 kgCO₂/kWh × 1,000 ÷ 0.7 km/kWh',
  hydrogen: '11.39 kgCO₂/kgH₂ × 1,000 ÷ 16.25 km/kgH₂',
};
