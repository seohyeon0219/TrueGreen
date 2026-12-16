import { describe, expect, it } from 'vitest';
import route from '../data/route.json';
import assumptions from '../data/assumptions.json';
import { simulate } from './simulate';
import type { Assumptions, RouteData, SimulationRoute } from './types';
import {
  clampHeadway,
  endAlignedSteps,
  currentHeadways,
  directionStops,
  headwayRange,
  pickStop,
  rangeSegments,
  stopSiblings,
  stopPlaces,
  completeRange,
  toScenario,
  updateInput,
} from './scenario';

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

describe('endAlignedSteps (목표 배차 슬라이더 눈금)', () => {
  // 청라 중심부 평일 08시: 상한 60/5.75 ≈ 10.4348분
  const cases = [60 / 5.75, 60 / 3.95, 10.43, 12, 8.571];

  it.each(cases)('상한 %f: 모든 칸이 저장 후 같은 칸으로 돌아온다', (max) => {
    const range = { min: 8, max, locked: false };
    const { n, toIndex, fromIndex } = endAlignedSteps(8, max, 0.1);
    for (let i = 0; i <= n; i++) {
      expect(toIndex(clampHeadway(fromIndex(i), range)), `칸 ${i}`).toBe(i);
    }
  });

  it.each(cases)('상한 %f: 하한에서 한 칸 올리면 값이 커지고, 마지막 칸은 정확히 상한', (max) => {
    const range = { min: 8, max, locked: false };
    const { n, toIndex, fromIndex } = endAlignedSteps(8, max, 0.1);
    expect(toIndex(8)).toBe(0);
    expect(clampHeadway(fromIndex(1), range)).toBeGreaterThan(8);
    expect(fromIndex(n)).toBe(max);
    expect(toIndex(max)).toBe(n);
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
        stopRange: null,
        newHeadwayMin: range.max!,
        shiftRatio: a.shiftRatio.slider.default,
        addedBusFuel: 'cng' as const,
      }),
    );
    expect(result.addedRiders).toBe(0);
  });

  it('배차를 줄이면 추가 승차가 늘고, 전환율을 올리면 회피 운행이 늘어난다', () => {
    const base = {
      dayType: 'weekday' as const,
      hour: 8,
      scopeId: 'cheongna-core',
      stopRange: null,
      newHeadwayMin: 8,
      addedBusFuel: 'cng' as const,
    };
    const low = simulate(route as SimulationRoute, a, toScenario({ ...base, shiftRatio: 0.33 }));
    const high = simulate(route as SimulationRoute, a, toScenario({ ...base, shiftRatio: 0.5 }));
    expect(low.addedRiders).toBeGreaterThan(0);
    expect(high.carTripsAvoided!).toBeGreaterThan(low.carTripsAvoided!);
  });
});

const base = () => ({
  dayType: 'weekday' as const,
  hour: 8,
  scopeId: 'all',
  stopRange: null,
  newHeadwayMin: 8,
  shiftRatio: 0.33,
  addedBusFuel: 'cng' as const,
});

describe('시작·끝 정류장 직접 고르기', () => {
  it('방향별 정류장 순서: 상행 1~11, 하행 11~20', () => {
    expect(directionStops(data, 'up')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(directionStops(data, 'down')).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  });

  it('같은 방향 앞→뒤만 구간으로 인정한다', () => {
    expect(rangeSegments(data, { fromSeq: 8, toSeq: 9 })?.map((s) => s.idx)).toEqual([7]);
    expect(rangeSegments(data, { fromSeq: 9, toSeq: 8 })).toBeNull();
    expect(rangeSegments(data, { fromSeq: 9, toSeq: 13 })).toBeNull(); // 상행→하행
  });

  it('지도 클릭: 한 번 누르면 시작만, 다음 정류장을 누르면 끝, 그다음은 새 시작', () => {
    const first = pickStop(data, null, 5)!;
    expect(first).toEqual({ fromSeq: 5, toSeq: null });
    expect(completeRange(first)).toBeNull();
    const second = pickStop(data, first, 9)!;
    expect(second).toEqual({ fromSeq: 5, toSeq: 9 });
    // 시작·끝을 다 고른 뒤 다른 정류장을 누르면 새 시작, 끝은 비움
    expect(pickStop(data, second, 7)).toEqual({ fromSeq: 7, toSeq: null });
    // 종점(20)은 같은 자리의 기점(1)으로 시작한다
    expect(pickStop(data, null, 20)).toEqual({ fromSeq: 1, toSeq: null });
  });

  it('상행·하행 점이 겹쳐 있어도 이어지는 방향으로 끝을 잡는다', () => {
    expect(stopSiblings(data, 8)).toEqual([8, 13]); // 롯데마트 상행·하행
    expect(stopSiblings(data, 6)).toEqual([6, 15]); // 회차 자료의 짝(한신더휴↔우미린)
    // 하행 롯데마트(13)를 눌러 시작한 뒤 초은고(9)를 누르면 상행 8→9
    expect(pickStop(data, { fromSeq: 13, toSeq: null }, 9)).toEqual({ fromSeq: 8, toSeq: 9 });
    // 서인천세무서(5) 뒤 앞쪽 경연초중(3)을 누르면 하행 16→18
    expect(pickStop(data, { fromSeq: 5, toSeq: null }, 3)).toEqual({ fromSeq: 16, toSeq: 18 });
    // 기점·종점이 같은 자리: 하행 끝으로는 20
    expect(pickStop(data, { fromSeq: 15, toSeq: null }, 1)).toEqual({ fromSeq: 15, toSeq: 20 });
    // 같은 정류장을 다시 누르면 시작 그대로
    expect(pickStop(data, { fromSeq: 8, toSeq: null }, 8)).toEqual({ fromSeq: 8, toSeq: null });
  });

  it('드롭다운 장소: 상행·하행 짝을 한 장소로 묶고, 어떤 두 장소든 한 방향으로 이어진다', () => {
    const places = stopPlaces(data);
    expect(places).toHaveLength(10);
    expect(places[0]).toMatchObject({ seq: 1, members: [1, 20] });
    for (const from of places) {
      const start = pickStop(data, null, from.seq)!;
      for (const to of places) {
        if (to === from) continue;
        const next = pickStop(data, start, to.seq)!;
        // 끝이 시작보다 앞쪽이면 반대 방향으로 이어져 구간이 0개가 되지 않는다
        expect(next.toSeq).not.toBeNull();
        expect(rangeSegments(data, completeRange(next)!)?.length).toBeGreaterThan(0);
      }
    }
  });

  it('시작만 고른 상태에서는 계산 대상 구간이 없다', () => {
    expect(currentHeadways(data, 'weekday', 8, 'all', { fromSeq: 5, toSeq: null })).toEqual([]);
    expect(toScenario({ ...base(), stopRange: { fromSeq: 5, toSeq: null } }).stopRange).toBe(
      undefined,
    );
  });

  it('고른 범위가 simulate의 stopRange로 넘어가 한 방향만 계산된다', () => {
    const input = {
      dayType: 'weekday' as const,
      hour: 8,
      scopeId: 'all',
      stopRange: { fromSeq: 8, toSeq: 9 },
      newHeadwayMin: 8,
      shiftRatio: 0.33,
      addedBusFuel: 'cng' as const,
    };
    expect(toScenario(input).stopRange).toEqual({ fromSeq: 8, toSeq: 9 });
    expect(currentHeadways(data, 'weekday', 8, 'all', input.stopRange)).toHaveLength(1);
    const result = simulate(route as SimulationRoute, a, toScenario(input));
    expect(result.addedRiders).toBeGreaterThan(0);
  });
});

describe('updateInput', () => {
  const start = {
    dayType: 'weekday' as const,
    hour: 8,
    scopeId: 'cheongna-core',
    stopRange: null,
    newHeadwayMin: 0,
    shiftRatio: 0.33,
    addedBusFuel: 'cng' as const,
  };
  const current = (input: typeof start | ReturnType<typeof updateInput>) =>
    headwayRange(
      a,
      currentHeadways(data, input.dayType, input.hour, input.scopeId, input.stopRange),
    ).max;

  it('시작만 고른 뒤 끝을 고르면 그 구간의 지금 배차에서 시작한다', () => {
    const base0 = { ...start, newHeadwayMin: current(start)! };
    const half = updateInput(data, a, base0, { stopRange: { fromSeq: 7, toSeq: null } });
    const full = updateInput(data, a, half, { stopRange: { fromSeq: 7, toSeq: 9 } });
    expect(full.newHeadwayMin).toBe(current(full));
  });

  it('지금 배차에 있던 값은 구간을 바꾸면 새 구간의 지금 배차로 따라간다', () => {
    const base = { ...start, newHeadwayMin: current(start)! };
    const next = updateInput(data, a, base, { stopRange: { fromSeq: 7, toSeq: 9 } });
    expect(next.newHeadwayMin).toBe(current(next));
  });

  it('줄여 둔 값은 시작·끝 정류장을 새로 골라도 유지된다', () => {
    const base = updateInput(
      data,
      a,
      { ...start, newHeadwayMin: current(start)! },
      {
        newHeadwayMin: 9,
      },
    );
    const half = updateInput(data, a, base, { stopRange: { fromSeq: 7, toSeq: null } });
    expect(half.newHeadwayMin).toBe(9);
    const full = updateInput(data, a, half, { stopRange: { fromSeq: 7, toSeq: 9 } });
    expect(full.newHeadwayMin).toBe(Math.min(9, current(full)!));
    const again = updateInput(data, a, full, { stopRange: { fromSeq: 4, toSeq: null } });
    const other = updateInput(data, a, again, { stopRange: { fromSeq: 4, toSeq: 8 } });
    expect(other.newHeadwayMin).toBe(Math.min(9, current(other)!));
  });

  it('지금 배차에 맞춰 둔 값은 시작만 고른 동안에도 기억했다가 새 구간의 지금 배차로 간다', () => {
    const base = updateInput(
      data,
      a,
      { ...start, newHeadwayMin: 9 },
      {
        newHeadwayMin: current(start)!,
      },
    );
    const half = updateInput(data, a, base, { stopRange: { fromSeq: 4, toSeq: null } });
    const full = updateInput(data, a, half, { stopRange: { fromSeq: 4, toSeq: 8 } });
    expect(full.newHeadwayMin).toBe(current(full));
  });

  it('줄여 둔 값은 새 범위 안에서 그대로 둔다', () => {
    const base = { ...start, newHeadwayMin: 9 };
    const next = updateInput(data, a, base, { hour: 9 });
    expect(next.newHeadwayMin).toBe(Math.min(9, current(next)!));
  });
});
