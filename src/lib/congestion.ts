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
// 연한 황토색에서 짙은 적갈색으로: 회색 배경 지도와 초록 브랜드색 위에서 구분되는 단일 방향 색 단계
export const LEVEL_COLORS = ['#e8c77a', '#dc9a45', '#c26a2a', '#93421d', '#5c2412'];
export const LEVEL_WEIGHTS = [4, 5, 6, 7, 8];
export const NO_DATA_COLOR = '#8f9792';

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

export function segmentGeometries(route: Pick<RouteData, 'stops' | 'segments'>): SegmentGeometry[] {
  const bySeq = new Map(route.stops.map((s) => [s.seq, s]));
  const out: SegmentGeometry[] = [];
  for (const segment of route.segments) {
    const from = bySeq.get(segment.fromSeq);
    const to = bySeq.get(segment.toSeq);
    if (!from || !to) continue;
    out.push({ segment, from, to, line: segmentLine(from, to) });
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
