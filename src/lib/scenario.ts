// 시나리오 입력 패널용 도우미. 계산(simulate.ts)은 건드리지 않고,
// 슬라이더 범위와 안내 문구에 필요한 값만 route.json·assumptions.json에서 읽는다.
import type { AddedBusFuel, Assumptions, DayType, RouteData, Scenario } from './types';

export type StopRange = { fromSeq: number; toSeq: number };

// 직접 고르는 중인 구간. 시작만 고른 상태에서는 toSeq가 null이다
export type StopPick = { fromSeq: number | null; toSeq: number | null };

/** 시작과 끝을 모두 고른 경우에만 구간 범위를 돌려준다 */
export function completeRange(pick: StopPick | null): StopRange | null {
  return pick && pick.fromSeq !== null && pick.toSeq !== null
    ? { fromSeq: pick.fromSeq, toSeq: pick.toSeq }
    : null;
}

export type ScenarioInput = {
  dayType: DayType;
  hour: number;
  scopeId: string;
  // 직접 고른 시작·끝 정류장. 있으면 scopeId 대신 이 범위 한 방향만 증편한다.
  // 끝을 아직 고르지 않았으면 계산하지 않는다
  stopRange: StopPick | null;
  newHeadwayMin: number;
  // 목표 배차가 "지금 배차"(슬라이더 오른쪽 끝)에 맞춰져 있는지. 끝 정류장을 고르기 전처럼
  // 지금 배차를 알 수 없는 동안에도 사용자의 선택을 기억하려고 따로 둔다. 없으면 값으로 판단한다.
  headwayIsCurrent?: boolean;
  shiftRatio: number;
  // 늘리는 버스의 연료. 기존 운행은 항상 노선 대표 연료(CNG)
  addedBusFuel: AddedBusFuel;
};

export type DirectionHeadway = {
  dir: 'up' | 'down';
  trips: number | null; // 시간당 운행횟수
  headwayMin: number | null; // 60 ÷ trips
};

type RouteLike = Pick<RouteData, 'segments' | 'scopes' | 'hourlySegments'>;

/**
 * 시작·끝 정류장 사이의 같은 방향 연속 구간. 고를 수 없는 조합이면 null.
 * simulate.ts의 stopRange 규칙(같은 방향, 이어진 구간)과 같다.
 */
export function rangeSegments(route: Pick<RouteData, 'segments'>, range: StopRange) {
  if (range.toSeq <= range.fromSeq) return null;
  const segs = route.segments
    .filter((s) => s.fromSeq >= range.fromSeq && s.toSeq <= range.toSeq)
    .sort((a, b) => a.fromSeq - b.fromSeq);
  const ok =
    segs.length > 0 &&
    segs[0].fromSeq === range.fromSeq &&
    segs[segs.length - 1].toSeq === range.toSeq &&
    segs.every((s, i) => i === 0 || (segs[i - 1].toSeq === s.fromSeq && s.dir === segs[0].dir));
  return ok ? segs : null;
}

/** 한 방향의 정류장 순번을 구간 순서대로 나열한다 */
export function directionStops(route: Pick<RouteData, 'segments'>, dir: 'up' | 'down'): number[] {
  const segs = route.segments
    .filter((s) => (s.dir ?? 'up') === dir)
    .sort((a, b) => a.fromSeq - b.fromSeq);
  return segs.length ? [segs[0].fromSeq, ...segs.map((s) => s.toSeq)] : [];
}

type StopRoute = Pick<RouteData, 'segments' | 'stops'> & {
  turnarounds?: { upStopSeq: number; downStopSeq: number }[];
};

/**
 * 같은 정류장의 상행·하행 짝. 지도에서는 두 점이 몇 m 거리라 겹쳐 보이므로
 * 하나를 눌러도 어느 쪽을 누른 것인지 알 수 없다. 이름이 같거나, 좌표가 같거나,
 * 회차 자료에서 짝으로 묶인 정류장을 한 무리로 본다.
 */
export function stopSiblings(route: StopRoute, seq: number): number[] {
  const at = route.stops.find((s) => s.seq === seq);
  if (!at) return [seq];
  const pair = route.turnarounds?.find((t) => t.upStopSeq === seq || t.downStopSeq === seq);
  const others = route.stops
    .filter(
      (s) =>
        s.seq !== seq &&
        (s.name === at.name ||
          (s.lat === at.lat && s.lng === at.lng) ||
          s.seq === pair?.upStopSeq ||
          s.seq === pair?.downStopSeq),
    )
    .map((s) => s.seq);
  return [seq, ...others];
}

/**
 * 짝 정류장(stopSiblings)을 한 장소로 묶은 목록. 순번이 가장 앞인 정류장이 대표다.
 * 드롭다운에서 상행·하행을 따로 고르지 않고 장소만 고르게 할 때 쓴다.
 */
export function stopPlaces(route: StopRoute): { seq: number; name: string; members: number[] }[] {
  const seen = new Set<number>();
  const places: { seq: number; name: string; members: number[] }[] = [];
  for (const stop of [...route.stops].sort((a, b) => a.seq - b.seq)) {
    if (seen.has(stop.seq)) continue;
    const members = stopSiblings(route, stop.seq);
    members.forEach((m) => seen.add(m));
    places.push({ seq: stop.seq, name: stop.name, members });
  }
  return places;
}

/**
 * 지도에서 정류장을 눌렀을 때 다음 선택 상태.
 * - 시작만 고른 상태에서 누른 정류장이 시작과 같은 방향 뒤쪽이면 끝이 된다.
 *   상행·하행 점이 겹쳐 있으므로, 시작과 누른 정류장 모두 짝까지 넣어 이어지는 조합을 찾는다.
 * - 그 밖에는(이미 시작·끝이 있거나, 이어지는 조합이 없으면) 누른 정류장이 새 시작이 되고 끝은 비운다.
 */
export function pickStop(route: StopRoute, current: StopPick | null, seq: number): StopPick | null {
  const clicked = stopSiblings(route, seq);
  if (current && current.fromSeq !== null && current.toSeq === null) {
    for (const from of stopSiblings(route, current.fromSeq)) {
      for (const to of clicked) {
        if (rangeSegments(route, { fromSeq: from, toSeq: to })) return { fromSeq: from, toSeq: to };
      }
    }
  }
  // 새 시작: 누른 점부터, 없으면 짝 중에서 출발할 수 있는 정류장
  const start = clicked.find((s) => canStart(route, s));
  return start === undefined ? null : { fromSeq: start, toSeq: null };
}

/** 그 정류장에서 같은 방향으로 더 갈 수 있는지 */
export function canStart(route: Pick<RouteData, 'segments'>, seq: number): boolean {
  return (['up', 'down'] as const).some((dir) => {
    const stops = directionStops(route, dir);
    const i = stops.indexOf(seq);
    return i >= 0 && i < stops.length - 1;
  });
}

/** 시나리오에서 증편 대상이 되는 구간 */
export function selectedSegments(
  route: Pick<RouteData, 'segments' | 'scopes'>,
  scopeId: string,
  stopRange: StopPick | null = null,
) {
  if (stopRange) {
    const range = completeRange(stopRange);
    return range ? (rangeSegments(route, range) ?? []) : [];
  }
  const scope = route.scopes.find((s) => s.id === scopeId);
  return scope ? route.segments.filter((s) => scope.segmentIdx.includes(s.idx)) : [];
}

/**
 * 선택한 요일·시간·구간의 방향별 현재 배차.
 * simulate.ts와 같은 기준: 각 방향 첫 구간의 시간당 운행횟수로 H0 = 60 / trips.
 */
export function currentHeadways(
  route: RouteLike,
  dayType: DayType,
  hour: number,
  scopeId: string,
  stopRange: StopPick | null = null,
): DirectionHeadway[] {
  const selected = selectedSegments(route, scopeId, stopRange);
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

/**
 * 오른쪽 끝을 max에 맞춘 슬라이더 눈금. 0..n-1칸은 min부터 step씩(clampHeadway가 저장하는
 * 0.1분 단위와 같은 값), n칸째는 max다. max에서 step/2 안쪽 눈금은 clampHeadway가 max로
 * 붙이므로 빼서, 어느 칸이든 저장한 뒤 다시 같은 칸으로 돌아오게 한다.
 */
export function endAlignedSteps(min: number, max: number, step: number) {
  const snap = step / 2;
  const n = Math.max(1, Math.floor((max - snap - min) / step - 1e-9) + 1);
  const toIndex = (v: number) =>
    v >= max - snap ? n : Math.min(n - 1, Math.max(0, Math.round((v - min) / step)));
  const fromIndex = (i: number) =>
    i >= n ? max : Math.round((min + Math.max(0, i) * step) * 1e6) / 1e6;
  return { n, toIndex, fromIndex };
}

/**
 * 입력을 바꾼 뒤의 시나리오. 요일·시간·구간이 바뀌면 배차 슬라이더 범위가 바뀌므로
 * 목표 배차를 다시 맞춘다. "지금 배차"에 있었다면 새 구간의 지금 배차로 따라가고,
 * 사용자가 줄여 둔 값이면 그 값을 새 범위 안으로만 맞춘다.
 * 끝 정류장을 고르기 전처럼 범위를 알 수 없을 때는 값을 건드리지 않는다.
 */
export function updateInput(
  route: RouteLike,
  a: Assumptions,
  prev: ScenarioInput,
  patch: Partial<ScenarioInput>,
): ScenarioInput {
  const next = { ...prev, ...patch };
  const after = headwayRange(
    a,
    currentHeadways(route, next.dayType, next.hour, next.scopeId, next.stopRange),
  );
  if ('newHeadwayMin' in patch) {
    const newHeadwayMin = clampHeadway(next.newHeadwayMin, after);
    return { ...next, newHeadwayMin, headwayIsCurrent: newHeadwayMin === after.max };
  }
  const before = headwayRange(
    a,
    currentHeadways(route, prev.dayType, prev.hour, prev.scopeId, prev.stopRange),
  );
  const wasCurrent =
    before.max !== null
      ? (prev.headwayIsCurrent ?? prev.newHeadwayMin === before.max)
      : (prev.headwayIsCurrent ?? true);
  if (after.max === null) return { ...next, headwayIsCurrent: wasCurrent };
  const target = wasCurrent ? after.max : next.newHeadwayMin;
  return { ...next, newHeadwayMin: clampHeadway(target, after), headwayIsCurrent: wasCurrent };
}

export function toScenario(input: ScenarioInput): Scenario {
  return {
    dayType: input.dayType,
    hours: [input.hour],
    scopeId: input.scopeId,
    newHeadwayMin: input.newHeadwayMin,
    addedBusFuel: input.addedBusFuel,
    overrides: { shiftRatio: input.shiftRatio },
    ...(completeRange(input.stopRange) ? { stopRange: completeRange(input.stopRange)! } : {}),
  };
}
