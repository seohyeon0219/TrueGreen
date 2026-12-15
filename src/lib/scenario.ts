// 시나리오 입력 패널용 도우미. 계산(simulate.ts)은 건드리지 않고,
// 슬라이더 범위와 안내 문구에 필요한 값만 route.json·assumptions.json에서 읽는다.
import type { Assumptions, DayType, RouteData, Scenario } from './types';

export type ScenarioInput = {
  dayType: DayType;
  hour: number;
  scopeId: string;
  newHeadwayMin: number;
  shiftRatio: number;
};

export type DirectionHeadway = {
  dir: 'up' | 'down';
  trips: number | null; // 시간당 운행횟수
  headwayMin: number | null; // 60 ÷ trips
};

/**
 * 선택한 요일·시간·구간의 방향별 현재 배차.
 * simulate.ts와 같은 기준: 각 방향 첫 구간의 시간당 운행횟수로 H0 = 60 / trips.
 */
export function currentHeadways(
  route: Pick<RouteData, 'segments' | 'scopes' | 'hourlySegments'>,
  dayType: DayType,
  hour: number,
  scopeId: string,
): DirectionHeadway[] {
  const scope = route.scopes.find((s) => s.id === scopeId);
  if (!scope) return [];
  const selected = route.segments.filter((s) => scope.segmentIdx.includes(s.idx));
  return (['up', 'down'] as const)
    .map((dir) => {
      const first = selected
        .filter((s) => (s.dir ?? 'up') === dir)
        .sort((a, b) => a.fromSeq - b.fromSeq)[0];
      if (!first) return null;
      const row = route.hourlySegments.find(
        (r) => r.dayType === dayType && r.hour === hour && r.segmentIdx === first.idx,
      );
      const trips = row && row.trips > 0 ? row.trips : null;
      return { dir, trips, headwayMin: trips === null ? null : 60 / trips };
    })
    .filter((d): d is DirectionHeadway => d !== null);
}

export type HeadwayRange = {
  min: number; // 증차 하한 (assumptions newHeadwayMin.floorMin)
  max: number | null; // 선택 범위의 가장 긴 현재 배차. 운행 자료가 없으면 null
  locked: boolean; // 이미 하한 이하로 운행해 줄일 수 없음
};

/** assumptions.json newHeadwayMin: 하한 floorMin, 상한·시작값 = 선택한 H0 중 가장 긴 값 */
export function headwayRange(a: Assumptions, headways: DirectionHeadway[]): HeadwayRange {
  const min = a.newHeadwayMin.value?.floorMin ?? 8;
  const known = headways.map((h) => h.headwayMin).filter((h): h is number => h !== null);
  if (!known.length) return { min, max: null, locked: true };
  const max = Math.max(...known);
  return { min, max, locked: max <= min };
}

/**
 * 슬라이더 값을 범위 안으로 맞춘다. 소수 첫째 자리까지 쓰되,
 * 상한(지금 배차) 근처는 상한 그대로 두어 "변경 없음"이 정확히 0이 되게 한다.
 */
export function clampHeadway(value: number, range: HeadwayRange): number {
  if (range.max === null || range.locked) return range.max ?? range.min;
  if (value >= range.max - 0.05) return range.max;
  return Math.max(range.min, Math.round(value * 10) / 10);
}

export function toScenario(input: ScenarioInput): Scenario {
  return {
    dayType: input.dayType,
    hours: [input.hour],
    scopeId: input.scopeId,
    newHeadwayMin: input.newHeadwayMin,
    overrides: { shiftRatio: input.shiftRatio },
  };
}
