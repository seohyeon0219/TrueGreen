import { describe, expect, it } from 'vitest';
import route from '../data/route.json';
import routeShape from '../data/route-shape.json';
import type { RouteData } from './types';
import {
  METRICS,
  dailySeries,
  hourlyGrid,
  rangeSummary,
  formatHour,
  hoursFor,
  levelLabel,
  levelOf,
  rowsAt,
  segmentGeometries,
  segmentLine,
  offsetPolyline,
  type RouteShape,
} from './congestion';

const data = route as RouteData;
const shape = routeShape as RouteShape;

describe('levelOf', () => {
  const t = METRICS.onboard.thresholds; // [10, 25, 50, 100]

  it('경계값은 위 단계에 넣는다', () => {
    expect(levelOf(0, t)).toBe(0);
    expect(levelOf(9.9, t)).toBe(0);
    expect(levelOf(10, t)).toBe(1);
    expect(levelOf(49.9, t)).toBe(2);
    expect(levelOf(100, t)).toBe(4);
    expect(levelOf(228.7, t)).toBe(4);
  });

  it('값이 없으면 null', () => {
    expect(levelOf(null, t)).toBeNull();
    expect(levelOf(undefined, t)).toBeNull();
  });

  it('범례 문구', () => {
    expect(levelLabel(0, METRICS.onboard)).toBe('10 미만');
    expect(levelLabel(2, METRICS.onboard)).toBe('25–50');
    expect(levelLabel(4, METRICS.onboard)).toBe('100 이상');
  });
});

describe('segmentLine', () => {
  const a = {
    seq: 1,
    stopId: '',
    stopNo: '',
    name: 'A',
    lat: 37.53,
    lng: 126.62,
    dailyOnOffAllRoutes: null,
  };
  const east = { ...a, seq: 2, name: 'B', lng: 126.63 };

  it('동쪽으로 가는 구간은 오른쪽(남쪽)으로 밀린다', () => {
    const [[lat1, lng1], [lat2, lng2]] = segmentLine(a, east, 20);
    expect(lat1).toBeLessThan(a.lat);
    expect(lat2).toBeLessThan(east.lat);
    expect((a.lat - lat1) * 110_540).toBeCloseTo(20, 5);
    expect(lng1).toBeCloseTo(a.lng, 9);
    expect(lng2).toBeCloseTo(east.lng, 9);
  });

  it('반대 방향은 반대쪽으로 밀린다', () => {
    const [[lat]] = segmentLine(east, a, 20);
    expect(lat).toBeGreaterThan(east.lat);
  });
});

describe('701번 route.json', () => {
  it('모든 구간을 정류장 좌표로 그릴 수 있다', () => {
    const g = segmentGeometries(data);
    expect(g).toHaveLength(data.segments.length);
    for (const { line } of g) {
      for (const [lat, lng] of line) {
        expect(lat).toBeGreaterThan(37.5);
        expect(lat).toBeLessThan(37.6);
        expect(lng).toBeGreaterThan(126.6);
        expect(lng).toBeLessThan(126.7);
      }
    }
  });

  it('평일 08시에는 모든 구간 관측값이 있다', () => {
    const rows = rowsAt(data, 'weekday', 8);
    expect(rows.size).toBe(data.segments.length);
    expect(hoursFor(data, 'weekday')).toContain(8);
  });

  it('운행이 없는 시간은 하루 계열에서 null', () => {
    const series = dailySeries(data, 'weekday', 0, 'onboard');
    expect(series).toHaveLength(24);
    expect(series[2]).toBeNull();
    expect(series[8]).not.toBeNull();
  });
});

describe('offsetPolyline', () => {
  it('동쪽으로 가는 선은 남쪽(오른쪽)으로 밀리고, 길이는 유지된다', () => {
    const line: [number, number][] = [
      [37.5, 126.6],
      [37.5, 126.61],
      [37.5, 126.62],
    ];
    const out = offsetPolyline(line, 10);
    expect(out).toHaveLength(3);
    for (const [lat] of out) expect(lat).toBeLessThan(37.5);
    expect(out[0][1]).toBeCloseTo(126.6, 6);
  });

  it('offset 0이면 그대로', () => {
    const line: [number, number][] = [
      [37.5, 126.6],
      [37.51, 126.6],
    ];
    expect(offsetPolyline(line, 0)).toEqual(line);
  });
});

describe('route-shape.json 도로 경로', () => {
  it('모든 구간에 경로가 있고, 양 끝이 정류장 좌표다', () => {
    const bySeq = new Map(data.stops.map((s) => [s.seq, s]));
    const byIdx = new Map(shape.segments.map((s) => [s.idx, s.line]));
    for (const seg of data.segments) {
      const line = byIdx.get(seg.idx);
      expect(line, `구간 ${seg.idx}`).toBeDefined();
      const from = bySeq.get(seg.fromSeq)!;
      const to = bySeq.get(seg.toSeq)!;
      expect(line![0]).toEqual([from.lat, from.lng]);
      expect(line![line!.length - 1]).toEqual([to.lat, to.lng]);
    }
  });

  it('경로마다 지금 route.json 구간과 같은 정류장 번호가 적혀 있다', () => {
    // 실패하면 route.json이 바뀐 것이다: node scripts/build_route_shape.mjs 로 다시 만든다
    const byIdx = new Map(shape.segments.map((s) => [s.idx, s]));
    for (const seg of data.segments) {
      const road = byIdx.get(seg.idx);
      expect([road?.fromSeq, road?.toSeq], `구간 ${seg.idx}`).toEqual([seg.fromSeq, seg.toSeq]);
    }
  });

  it('정류장 번호가 다른 경로는 쓰지 않고 직선으로 그린다', () => {
    const stale: RouteShape = {
      ...shape,
      segments: shape.segments.map((s) => (s.idx === 0 ? { ...s, fromSeq: 5, toSeq: 6 } : s)),
    };
    const g = segmentGeometries(data, stale);
    expect(g[0].line).toHaveLength(2);
    expect(g[0].line).toEqual(segmentLine(g[0].from, g[0].to, 8));
    expect(g[1].line.length).toBeGreaterThan(2);
  });

  it('정류장 번호가 없는 옛 경로 파일도 직선으로 그린다', () => {
    const old: RouteShape = {
      ...shape,
      segments: shape.segments.map(({ idx, line }) => ({ idx, line })),
    };
    expect(segmentGeometries(data, old).every((g) => g.line.length === 2)).toBe(true);
  });

  it('도로 경로로 그리면 직선보다 점이 많다', () => {
    const g = segmentGeometries(data, shape);
    expect(g).toHaveLength(data.segments.length);
    expect(g[0].line.length).toBeGreaterThan(2);
  });
});

describe('formatHour', () => {
  it('자정을 넘기면 00시로 표시', () => {
    expect(formatHour(8)).toBe('08:00–09:00');
    expect(formatHour(23)).toBe('23:00–00:00');
  });
});

describe('hourlyGrid', () => {
  const data = route as unknown as RouteData;

  it('한 방향 구간만 정류장 순서대로 24시간 값과 함께 돌려준다', () => {
    const up = hourlyGrid(data, 'weekday', 'up', 'onboard');
    expect(up.length).toBe(data.segments.filter((s) => s.dir === 'up').length);
    expect(up.map((r) => r.from.seq)).toEqual([...up.map((r) => r.from.seq)].sort((a, b) => a - b));
    for (const r of up) {
      expect(r.values).toHaveLength(24);
      expect(r.segment.dir).toBe('up');
    }
  });

  it('값은 rowsAt과 같고, 운행 기록이 없는 시간은 trips 0·값 null이다', () => {
    const down = hourlyGrid(data, 'weekday', 'down', 'avgLoad');
    const at8 = rowsAt(data, 'weekday', 8);
    for (const r of down) {
      expect(r.values[8]).toBe(at8.get(r.segment.idx)?.avgLoad ?? null);
      r.trips.forEach((t, h) => {
        if (t === 0) expect(r.values[h]).toBeNull();
      });
    }
  });
});

describe('rangeSummary', () => {
  const data = route as unknown as RouteData;

  it('고른 구간들의 거리 합·평균·최대를 낸다', () => {
    const idx = data.segments
      .filter((s) => s.dir === 'up')
      .slice(3, 7)
      .map((s) => s.idx);
    const sum = rangeSummary(data, 'weekday', 8, idx, 'onboard');
    const rows = rowsAt(data, 'weekday', 8);
    const vals = idx.map((i) => rows.get(i)?.onboard).filter((v): v is number => v != null);
    expect(sum.segments).toHaveLength(4);
    expect(sum.distanceM).toBe(
      data.segments.filter((s) => idx.includes(s.idx)).reduce((a, s) => a + s.distanceM, 0),
    );
    expect(sum.avg).toBeCloseTo(vals.reduce((a, b) => a + b, 0) / vals.length);
    expect(sum.max?.value).toBe(Math.max(...vals));
    expect(sum.series[8]).toBeCloseTo(sum.avg!);
    expect(sum.series).toHaveLength(24);
  });

  it('운행이 없는 시간은 값이 비어 있다', () => {
    const idx = data.segments.filter((s) => s.dir === 'up').map((s) => s.idx);
    const sum = rangeSummary(data, 'weekday', 2, idx, 'onboard');
    expect(sum.avg).toBeNull();
    expect(sum.max).toBeNull();
    expect(sum.trips).toBeNull();
  });
});
