// 혼잡도 지도용 계산 도우미. 화면(MapView)과 분리해 테스트할 수 있게 둔다.
import type { DayType, HourlySegment, RouteData, Segment, Stop } from './types';

export type CongestionMetric = 'onboard' | 'avgLoad';

export type MetricDef = {
  key: CongestionMetric;
  label: string;
  unit: string;
  description: string;
  // 단계 경계값. 길이 4 → 5단계
  thresholds: number[];
};

// 경계값은 2026-06 평균 자료의 분포(중앙값·상위 20%·상위 5%)를 보고 정했다.
export const METRICS: Record<CongestionMetric, MetricDef> = {
  onboard: {
    key: 'onboard',
    label: '구간 재차인원',
    unit: '명/시간',
    description: '1시간 동안 이 구간을 지나간 모든 버스에 타고 있던 승객 수(통행)의 합',
    thresholds: [10, 25, 50, 100],
  },
  avgLoad: {
    key: 'avgLoad',
    label: '버스 1대당 탑승',
    unit: '명/대',
    description: '구간 재차인원 ÷ 운행횟수. 버스 한 대가 이 구간을 지날 때 평균 탑승 인원',
    thresholds: [5, 10, 20, 30],
  },
};

// 한 가지 색(파랑)의 밝음→어두움 단계. 값이 클수록 진하고 굵게 그린다.
export const LEVEL_COLORS = ['#84b9f3', '#519ced', '#257de0', '#1b64be', '#0e3d7e'];
export const LEVEL_WEIGHTS = [4, 5, 6, 7, 8];
export const NO_DATA_COLOR = '#9c9c9c';

/** 값이 속한 단계(0~4). 값이 없으면 null */
export function levelOf(value: number | null | undefined, thresholds: number[]): number | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  let level = 0;
  for (const t of thresholds) if (value >= t) level += 1;
  return level;
}

export function levelLabel(level: number, def: MetricDef): string {
  const t = def.thresholds;
  if (level === 0) return `${t[0]} 미만`;
  if (level === t.length) return `${t[t.length - 1]} 이상`;
  return `${t[level - 1]}–${t[level]}`;
}

export function hoursFor(route: Pick<RouteData, 'hourlySegments'>, dayType: DayType): number[] {
  const set = new Set<number>();
  for (const h of route.hourlySegments) if (h.dayType === dayType) set.add(h.hour);
  return [...set].sort((a, b) => a - b);
}

/** 특정 요일·시간대의 구간별 관측값. 구간 idx → 행 */
export function rowsAt(
  route: Pick<RouteData, 'hourlySegments'>,
  dayType: DayType,
  hour: number,
): Map<number, HourlySegment> {
  const map = new Map<number, HourlySegment>();
  for (const h of route.hourlySegments) {
    if (h.dayType === dayType && h.hour === hour) map.set(h.segmentIdx, h);
  }
  return map;
}

/** 한 구간의 0~23시 값 (관측이 없는 시간은 null) */
export function dailySeries(
  route: Pick<RouteData, 'hourlySegments'>,
  dayType: DayType,
  segmentIdx: number,
  metric: CongestionMetric,
): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: 24 }, () => null);
  for (const h of route.hourlySegments) {
    if (h.dayType === dayType && h.segmentIdx === segmentIdx) out[h.hour] = h[metric];
  }
  return out;
}

export type LatLng = [number, number];

const M_PER_DEG_LAT = 110_540;
const M_PER_DEG_LNG_AT_EQUATOR = 111_320;

/**
 * 구간을 정류장 좌표 사이 직선으로 그린다(실제 도로 모양은 아님).
 * 상행·하행이 겹치지 않도록 진행 방향 오른쪽으로 offsetM 미터 밀어 둔다.
 */
export function segmentLine(from: Stop, to: Stop, offsetM = 18): LatLng[] {
  const cos = Math.cos((((from.lat + to.lat) / 2) * Math.PI) / 180);
  const dx = (to.lng - from.lng) * M_PER_DEG_LNG_AT_EQUATOR * cos; // 동쪽(m)
  const dy = (to.lat - from.lat) * M_PER_DEG_LAT; // 북쪽(m)
  const len = Math.hypot(dx, dy);
  if (len === 0 || offsetM === 0) {
    return [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ];
  }
  // 진행 방향 (dx, dy)의 오른쪽 법선 = (dy, -dx)
  const ox = (dy / len) * offsetM;
  const oy = (-dx / len) * offsetM;
  const dLat = oy / M_PER_DEG_LAT;
  const dLng = ox / (M_PER_DEG_LNG_AT_EQUATOR * cos);
  return [
    [from.lat + dLat, from.lng + dLng],
    [to.lat + dLat, to.lng + dLng],
  ];
}

export type SegmentGeometry = {
  segment: Segment;
  from: Stop;
  to: Stop;
  line: LatLng[];
};

/** scripts/build_route_shape.mjs 가 만든 구간별 도로 경로 (src/data/route-shape.json) */
export type RouteShape = {
  meta: { method: string; source: string; generatedAt: string };
  // JSON에서 읽으므로 [위도, 경도] 쌍을 number[]로 받는다
  // fromSeq·toSeq는 경로를 만들 때의 route.json 구간 정류장 번호. 지금 구간과 다르면 쓰지 않는다.
  segments: { idx: number; fromSeq?: number; toSeq?: number; line: number[][] }[];
};

/**
 * 꺾인 선을 진행 방향 오른쪽으로 offsetM 미터 평행 이동한다.
 * 같은 도로를 오가는 상행·하행 선이 겹치지 않게 하려는 용도다.
 * 꼭짓점마다 앞뒤 선분 방향의 평균에 수직인 쪽으로 민다.
 */
export function offsetPolyline(line: LatLng[], offsetM: number): LatLng[] {
  if (line.length < 2 || offsetM === 0) return line.map(([lat, lng]) => [lat, lng]);
  const cos = Math.cos((line[0][0] * Math.PI) / 180);
  const toXY = ([lat, lng]: LatLng) => [lng * M_PER_DEG_LNG_AT_EQUATOR * cos, lat * M_PER_DEG_LAT];
  const pts = line.map(toXY);

  const unit = (i: number) => {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const len = Math.hypot(x2 - x1, y2 - y1);
    return len === 0 ? null : [(x2 - x1) / len, (y2 - y1) / len];
  };

  return line.map(([lat, lng], i) => {
    const prev = i > 0 ? unit(i - 1) : null;
    const next = i < line.length - 1 ? unit(i) : null;
    const a = prev ?? next;
    const b = next ?? prev;
    if (!a || !b) return [lat, lng];
    let dx = a[0] + b[0];
    let dy = a[1] + b[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) {
      // 제자리에서 되돌아가는 점: 앞 선분 기준으로만 민다
      [dx, dy] = a;
    } else {
      dx /= len;
      dy /= len;
    }
    // 진행 방향 (dx, dy)의 오른쪽 법선 = (dy, -dx)
    return [
      lat + (-dx * offsetM) / M_PER_DEG_LAT,
      lng + (dy * offsetM) / (M_PER_DEG_LNG_AT_EQUATOR * cos),
    ];
  });
}

/**
 * 구간마다 지도에 그릴 선을 만든다.
 * shape(도로 경로)가 있으면 그 경로를, 없으면 정류장 사이 직선을 쓴다.
 */
/**
 * 도로 경로가 이 구간의 것인지 확인한다. route.json을 다시 만들어 구간 순서가 바뀌었는데
 * route-shape.json을 다시 만들지 않으면, 같은 idx라도 다른 정류장 사이의 경로일 수 있다.
 */
export function roadMatches(
  road: RouteShape['segments'][number] | undefined,
  segment: Pick<Segment, 'fromSeq' | 'toSeq'>,
): boolean {
  return (
    road !== undefined &&
    road.fromSeq === segment.fromSeq &&
    road.toSeq === segment.toSeq &&
    road.line.length >= 2
  );
}

export function segmentGeometries(
  route: Pick<RouteData, 'stops' | 'segments'>,
  shape?: RouteShape,
  offsetM = 8,
): SegmentGeometry[] {
  const bySeq = new Map(route.stops.map((s) => [s.seq, s]));
  const shapeByIdx = new Map(shape?.segments.map((s) => [s.idx, s]));
  const out: SegmentGeometry[] = [];
  for (const segment of route.segments) {
    const from = bySeq.get(segment.fromSeq);
    const to = bySeq.get(segment.toSeq);
    if (!from || !to) continue;
    const line = roadMatches(shapeByIdx.get(segment.idx), segment)
      ? offsetPolyline(shapeByIdx.get(segment.idx)!.line as LatLng[], offsetM)
      : segmentLine(from, to, offsetM);
    out.push({ segment, from, to, line });
  }
  return out;
}

export function formatHour(hour: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hour)}:00–${pad((hour + 1) % 24)}:00`;
}

export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return '자료 없음';
  return value.toLocaleString('ko-KR', { maximumFractionDigits: digits });
}

/** 혼잡도 차트 한 줄: 한 구간의 0~23시 값. 운행 기록이 없는 시간은 trips가 0이다. */
export type HourlyGridRow = {
  segment: Segment;
  from: Stop;
  to: Stop;
  values: (number | null)[];
  trips: number[];
};

/** 한 방향 구간들을 정류장 순서대로, 각 구간의 시간대별 값과 함께 돌려준다 */
export function hourlyGrid(
  route: Pick<RouteData, 'stops' | 'segments' | 'hourlySegments'>,
  dayType: DayType,
  dir: 'up' | 'down',
  metric: CongestionMetric,
): HourlyGridRow[] {
  const bySeq = new Map(route.stops.map((s) => [s.seq, s]));
  const rows = new Map<number, HourlyGridRow>();
  for (const segment of route.segments) {
    if (segment.dir !== dir) continue;
    const from = bySeq.get(segment.fromSeq);
    const to = bySeq.get(segment.toSeq);
    if (!from || !to) continue;
    rows.set(segment.idx, {
      segment,
      from,
      to,
      values: Array.from({ length: 24 }, () => null),
      trips: Array.from({ length: 24 }, () => 0),
    });
  }
  for (const h of route.hourlySegments) {
    const row = h.dayType === dayType ? rows.get(h.segmentIdx) : undefined;
    if (!row) continue;
    row.values[h.hour] = h[metric];
    row.trips[h.hour] = h.trips;
  }
  return [...rows.values()].sort((a, b) => a.from.seq - b.from.seq);
}

/** 시작~끝으로 고른 범위 전체 요약. 지도 카드에 쓴다 */
export type RangeSummary = {
  segments: Segment[];
  distanceM: number;
  // 고른 시간대의 값: 값이 있는 구간들의 평균과 가장 큰 구간
  avg: number | null;
  max: { value: number; from: Stop; to: Stop } | null;
  // 고른 시간대의 평균 운행횟수 (구간마다 조금씩 다를 수 있어 평균)
  trips: number | null;
  // 0~23시 범위 평균
  series: (number | null)[];
};

export function rangeSummary(
  route: Pick<RouteData, 'stops' | 'segments' | 'hourlySegments'>,
  dayType: DayType,
  hour: number,
  segmentIdx: number[],
  metric: CongestionMetric,
): RangeSummary {
  const want = new Set(segmentIdx);
  const segments = route.segments.filter((s) => want.has(s.idx));
  const bySeq = new Map(route.stops.map((s) => [s.seq, s]));
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

  const perHour: number[][] = Array.from({ length: 24 }, () => []);
  const tripsNow: number[] = [];
  let max: RangeSummary['max'] = null;
  for (const h of route.hourlySegments) {
    if (h.dayType !== dayType || !want.has(h.segmentIdx)) continue;
    const v = h[metric];
    if (v !== null) perHour[h.hour].push(v);
    if (h.hour !== hour) continue;
    if (h.trips > 0) tripsNow.push(h.trips);
    if (v !== null && (!max || v > max.value)) {
      const seg = segments.find((s) => s.idx === h.segmentIdx)!;
      max = { value: v, from: bySeq.get(seg.fromSeq)!, to: bySeq.get(seg.toSeq)! };
    }
  }
  return {
    segments,
    distanceM: segments.reduce((sum, s) => sum + s.distanceM, 0),
    avg: mean(perHour[hour]),
    max,
    trips: mean(tripsNow),
    series: perHour.map(mean),
  };
}
