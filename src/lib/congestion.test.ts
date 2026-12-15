import { describe, expect, it } from 'vitest';
import route from '../data/route.json';
import type { RouteData } from './types';
import {
  METRICS,
  dailySeries,
  formatHour,
  hoursFor,
  levelLabel,
  levelOf,
  rowsAt,
  segmentGeometries,
  segmentLine,
} from './congestion';

const data = route as RouteData;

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

describe('formatHour', () => {
  it('자정을 넘기면 00시로 표시', () => {
    expect(formatHour(8)).toBe('08:00–09:00');
    expect(formatHour(23)).toBe('23:00–00:00');
  });
});
