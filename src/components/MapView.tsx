import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  CircleMarker,
  MapContainer,
  Pane,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import type { LatLngBoundsExpression, LeafletMouseEvent, Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { DayType, RouteData } from '../lib/types';
import routeShape from '../data/route-shape.json';
import { stopSiblings } from '../lib/scenario';
import {
  LEVEL_COLORS,
  LEVEL_WEIGHTS,
  METRICS,
  NO_DATA_COLOR,
  rangeSummary,
  formatHour,
  formatNumber,
  hoursFor,
  levelLabel,
  levelOf,
  rowsAt,
  segmentGeometries,
  type CongestionMetric,
  type MetricDef,
  type RouteShape,
} from '../lib/congestion';

const ROAD_SHAPE = routeShape as RouteShape;

// 기본값: OpenStreetMap 표준 타일 (무료, 저작자 표시 필수, 대량·오프라인 다운로드 금지)
// https://operations.osmfoundation.org/policies/tiles/
const TILE_URL = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  import.meta.env.VITE_TILE_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// 시작·끝 정류장 점과 이름표 색. 고른 구간의 파란 혼잡도 선과 어울리게 가장 진한 단계 색을 쓴다.
// styles.css .stop-label과 같은 값
const SELECT_COLOR = LEVEL_COLORS[LEVEL_COLORS.length - 1];
// 구간을 고르면 나머지 노선은 이 색으로 흐리게 깔아 고른 구간의 혼잡도 색이 도드라지게 한다
const MUTED_COLOR = '#7d8782';
// 고른 구간·누른 구간은 혼잡도 굵기보다 이만큼 굵게, 흰 테두리는 그보다 이만큼 더 굵게
const PICK_EXTRA = 2;
// 정류장 점에서 이 거리(px) 안을 누르면 선이 아니라 정류장을 누른 것으로 본다
const STOP_SNAP_PX = 20;
const CASING_EXTRA = 5;

const DAY_LABEL: Record<DayType, string> = { weekday: '평일', holiday: '휴일' };
const DIR_LABEL = { up: '상행', down: '하행' } as const;

type Props = {
  route: RouteData;
  dayType: DayType;
  hour: number;
  onHourChange: (hour: number) => void;
  // 시나리오에서 고른 적용 구간. 나머지 구간은 회색으로 흐리게 그린다 (없으면 전부 보통)
  activeSegments?: ReadonlySet<number>;
  // 직접 고른 시작~끝 사이 구간. 혼잡도 색 그대로 굵게, 흰 테두리로 강조하고 요약 카드를 띄운다
  highlightSegments?: ReadonlySet<number>;
  // 직접 고른 시작·끝 정류장과, 정류장을 눌렀을 때 부를 함수
  selectedStops?: { fromSeq: number | null; toSeq: number | null } | null;
  onStopClick?: (seq: number) => void;
  // 지도의 빈 곳(정류장·선이 아닌 바탕)이나 카드의 ×를 눌렀을 때. 고른 시작·끝을 비운다
  onClearStops?: () => void;
  // 색으로 표시할 값. 아래 혼잡도 차트와 함께 쓰려고 App이 가진다
  metric: CongestionMetric;
  onMetricChange: (metric: CongestionMetric) => void;
};

export default function MapView({
  route,
  dayType,
  hour,
  onHourChange,
  activeSegments,
  highlightSegments,
  selectedStops,
  onStopClick,
  onClearStops,
  metric,
  onMetricChange: setMetric,
}: Props) {
  const def = METRICS[metric];
  const lineWeight = (value: number | null) => {
    const level = levelOf(value, def.thresholds);
    return level === null ? 4 : LEVEL_WEIGHTS[level];
  };
  const geometries = useMemo(() => segmentGeometries(route, ROAD_SHAPE), [route]);
  const hours = useMemo(() => hoursFor(route, dayType), [route, dayType]);
  const rows = useMemo(() => rowsAt(route, dayType, hour), [route, dayType, hour]);
  const hasHour = hours.includes(hour);

  const bounds = useMemo<LatLngBoundsExpression>(() => {
    const lats = route.stops.map((s) => s.lat);
    const lngs = route.stops.map((s) => s.lng);
    return [
      [Math.min(...lats), Math.min(...lngs)],
      [Math.max(...lats), Math.max(...lngs)],
    ];
  }, [route]);

  const [map, setMap] = useState<LeafletMap | null>(null);

  // 지도에서 누를 수 있는 것은 정류장뿐이다. 점이 작아서 선 위를 누르는 일이 많으므로,
  // 선을 눌렀어도 정류장 점 가까이면 그 정류장을 누른 것으로 본다. 정류장에서 먼 선은 아무 일도 없다.
  const onLineClick = (e: LeafletMouseEvent) => {
    if (!map || !onStopClick) return;
    let nearest: { seq: number; d: number } | null = null;
    for (const s of route.stops) {
      const d = map.latLngToContainerPoint([s.lat, s.lng]).distanceTo(e.containerPoint);
      if (d <= STOP_SNAP_PX && (!nearest || d < nearest.d)) nearest = { seq: s.seq, d };
    }
    if (nearest) onStopClick(nearest.seq);
  };

  // 시작·끝으로 고른 정류장과 같은 자리의 반대 방향 정류장. 상·하행 점이 바로 옆에 붙어 있어
  // 그대로 그리면 초록 원 옆에 흰 점이 하나 더 보여 선이 흰 점에서 시작하는 것처럼 보인다.
  const hiddenStops = useMemo(() => {
    const ends = [selectedStops?.fromSeq, selectedStops?.toSeq].filter(
      (seq): seq is number => seq !== null && seq !== undefined,
    );
    const hidden = new Set<number>();
    for (const seq of ends)
      for (const sib of stopSiblings(route, seq)) if (!ends.includes(sib)) hidden.add(sib);
    return hidden;
  }, [route, selectedStops?.fromSeq, selectedStops?.toSeq]);

  return (
    <section className="map-view" aria-label={`${route.meta.routeNo}번 구간별 혼잡도 지도`}>
      <div className="map-toolbar">
        <p className="map-when">
          {DAY_LABEL[dayType]} {formatHour(hour)}
        </p>

        <div className="segmented" role="group" aria-label="색으로 표시할 값">
          {(Object.keys(METRICS) as CongestionMetric[]).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={metric === m}
              onClick={() => setMetric(m)}
              title={METRICS[m].description}
            >
              {METRICS[m].label}
            </button>
          ))}
        </div>
      </div>

      <div className="map-frame">
        <MapContainer
          ref={setMap}
          bounds={bounds}
          boundsOptions={{ padding: [24, 24] }}
          scrollWheelZoom
          className="leaflet-map"
        >
          <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} className="base-tiles" />
          <BlankClick onClick={() => onClearStops?.()} />
          <FollowSize />

          {/* 강조 테두리는 혼잡도 선 아래 층(400보다 낮은 390)에 깐다. 나중에 추가돼도 선을 덮지 않는다.
              테두리는 각 선과 같은 경로·같은 평행 이동을 쓰고, 선 굵기보다 조금만 굵게 그린다. */}
          <Pane name="range-highlight" style={{ zIndex: 390 }}>
            {geometries
              .filter(({ segment }) => highlightSegments?.has(segment.idx))
              .map(({ segment, line }) => {
                const base = lineWeight(rows.get(segment.idx)?.[metric] ?? null);
                return (
                  <Polyline
                    key={`hl-${segment.idx}`}
                    positions={line}
                    interactive={false}
                    pathOptions={{
                      // 고른 구간은 흰 테두리를 둘러 지도 위로 떠 보이게 한다
                      color: '#ffffff',
                      weight: base + PICK_EXTRA + CASING_EXTRA,
                      opacity: 1,
                      lineCap: 'round',
                      lineJoin: 'round',
                    }}
                  />
                );
              })}
          </Pane>

          {geometries.map(({ segment, from, to, line }) => {
            const row = rows.get(segment.idx);
            const value = row ? row[metric] : null;
            const level = levelOf(value, def.thresholds);
            const isPicked = !!highlightSegments?.has(segment.idx);
            // 적용 구간(직접 고른 시작~끝 등) 밖은 한 가지 모양으로 흐리게
            const muted = !!activeSegments && !activeSegments.has(segment.idx);
            const levelColor = level === null ? NO_DATA_COLOR : LEVEL_COLORS[level];
            const color = muted ? MUTED_COLOR : levelColor;
            const weight = level === null ? 4 : LEVEL_WEIGHTS[level];
            return (
              <Fragment key={segment.idx}>
                <Polyline
                  positions={line}
                  interactive={false}
                  pathOptions={{
                    color,
                    weight: isPicked ? weight + PICK_EXTRA : muted ? 4 : weight,
                    opacity: muted ? 0.65 : 1,
                    lineCap: 'round',
                    lineJoin: 'round',
                    // 자료 없는 구간은 고른 구간이어도 점선으로 둔다
                    dashArray: level === null ? '2 8' : undefined,
                  }}
                />
                {/* 보이는 선은 4~8px로 얇아서 누르기 어렵다. 투명한 굵은 선을 겹쳐 누르는 범위를 넓힌다 */}
                <Polyline
                  positions={line}
                  pathOptions={{ color: '#000', weight: 16, opacity: 0, lineCap: 'round' }}
                  eventHandlers={{ click: onLineClick }}
                >
                  <Tooltip sticky>
                    <strong>
                      {from.name} → {to.name}
                    </strong>
                    <br />
                    {segment.dir ? `${DIR_LABEL[segment.dir]} · ` : ''}
                    {def.label} {formatNumber(value)}
                    {value === null ? '' : ` ${def.unit}`}
                  </Tooltip>
                </Polyline>
              </Fragment>
            );
          })}

          {/* 정류장 점은 구간 선(400)보다 위 층에 둔다. 선의 누르는 범위가 넓어서
              정류장 바로 옆을 눌러도 선이 먼저 잡히던 문제를 막는다. */}
          <Pane name="stops" style={{ zIndex: 450 }}>
            {route.stops.map((s) => {
              const end =
                selectedStops?.fromSeq === s.seq
                  ? '시작'
                  : selectedStops?.toSeq === s.seq
                    ? '끝'
                    : null;
              return (
                <Fragment key={s.seq}>
                  {!hiddenStops.has(s.seq) && (
                    <CircleMarker
                      center={[s.lat, s.lng]}
                      radius={end ? 7 : 4}
                      interactive={false}
                      pathOptions={{
                        // 시작·끝은 흰 채움에 진한 남색 굵은 테두리로, 일반 정류장 점보다 크게
                        color: end ? SELECT_COLOR : '#24302b',
                        weight: end ? 3.5 : 1.5,
                        fillColor: '#ffffff',
                        fillOpacity: 1,
                      }}
                    />
                  )}
                  {/* 보이는 점은 반지름 4px로 작아서, 투명한 큰 원을 겹쳐 누르는 범위를 넓힌다 */}
                  <CircleMarker
                    center={[s.lat, s.lng]}
                    radius={11}
                    pathOptions={{ stroke: false, fillColor: '#000', fillOpacity: 0 }}
                    eventHandlers={
                      onStopClick
                        ? {
                            // 시작·끝 이름표 클릭도 이 원으로 전달되므로(Leaflet 툴팁의 이벤트 부모), 이름표에서 온 클릭은 무시한다
                            click: (e) => {
                              const target = e.originalEvent?.target as Element | null;
                              if (target?.closest('.leaflet-tooltip')) return;
                              onStopClick(s.seq);
                            },
                          }
                        : undefined
                    }
                  >
                    <Tooltip
                      key={end ?? 'none'}
                      direction="top"
                      offset={[0, -8]}
                      permanent={end !== null}
                      // 이름표를 눌러도 아래 지도(빈 곳 → 선택 초기화)나 선으로 클릭이 새지 않게 하고, 눌러도 아무 일이 없다
                      interactive={end !== null}
                      className={end ? 'stop-label' : undefined}
                    >
                      {end ? `${end}: ` : ''}
                      {s.name}
                    </Tooltip>
                  </CircleMarker>
                </Fragment>
              );
            })}
          </Pane>
        </MapContainer>

        <Legend def={def} />
        {!hasHour && (
          <p className="map-notice" role="status">
            {DAY_LABEL[dayType]} {formatHour(hour)}에는 운행 자료가 없습니다.
          </p>
        )}

        {selectedStops?.fromSeq != null && (
          <RangeCard
            route={route}
            dayType={dayType}
            hour={hour}
            metric={metric}
            fromSeq={selectedStops.fromSeq}
            toSeq={selectedStops.toSeq}
            segmentIdx={highlightSegments ? [...highlightSegments] : []}
            onSelectHour={onHourChange}
            onClose={() => onClearStops?.()}
          />
        )}
      </div>

      <details className="map-table">
        <summary>
          {DAY_LABEL[dayType]} {formatHour(hour)} 구간별 수치 표로 보기
        </summary>
        {/* 좁은 화면에서는 표만 가로로 스크롤해 오른쪽 열이 잘리지 않게 한다 */}
        <div className="map-table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">방향</th>
                <th scope="col">구간</th>
                <th scope="col">거리(m)</th>
                <th scope="col">재차인원(명/시간)</th>
                <th scope="col">운행(회)</th>
                <th scope="col">1대당(명/대)</th>
              </tr>
            </thead>
            <tbody>
              {geometries.map(({ segment, from, to }) => {
                const row = rows.get(segment.idx);
                return (
                  <tr key={segment.idx} aria-selected={!!highlightSegments?.has(segment.idx)}>
                    <td>{segment.dir ? DIR_LABEL[segment.dir] : '-'}</td>
                    <td>
                      {from.name} → {to.name}
                    </td>
                    <td className="num">{segment.distanceM.toLocaleString('ko-KR')}</td>
                    <td className="num">{formatNumber(row?.onboard)}</td>
                    <td className="num">{formatNumber(row?.trips)}</td>
                    <td className="num">{formatNumber(row?.avgLoad)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>

      <p className="map-source">
        자료: {route.meta.sources.hourly}. 노선 경로: 정류장 사이를 OSRM 도로 길찾기로 이은 것으로(
        {ROAD_SHAPE.meta.generatedAt} 생성), 실제 버스 경로와 일부 다를 수 있습니다. 가정역 회차
        구간은 직선으로 표시합니다. 도로 데이터 © OpenStreetMap contributors.
      </p>
    </section>
  );
}

function Legend({ def }: { def: MetricDef }) {
  return (
    <div className="map-legend" aria-label="범례">
      <div className="legend-title">
        {def.label} <span>({def.unit})</span>
      </div>
      <ul>
        {LEVEL_COLORS.map((c, i) => (
          <li key={c}>
            <span
              className="legend-swatch"
              style={{ background: c, height: LEVEL_WEIGHTS[i] }}
              aria-hidden
            />
            {levelLabel(i, def)}
          </li>
        ))}
        <li>
          <span className="legend-swatch legend-swatch-nodata" aria-hidden />
          자료 없음
        </li>
      </ul>
    </div>
  );
}

type RangeCardProps = {
  route: RouteData;
  dayType: DayType;
  hour: number;
  metric: CongestionMetric;
  fromSeq: number;
  toSeq: number | null;
  segmentIdx: number[];
  onSelectHour: (hour: number) => void;
  onClose: () => void;
};

/** 시작~끝 범위 요약 카드. 시작만 골랐으면 끝을 고르라는 안내만 보인다 */
function RangeCard({
  route,
  dayType,
  hour,
  metric,
  fromSeq,
  toSeq,
  segmentIdx,
  onSelectHour,
  onClose,
}: RangeCardProps) {
  const def = METRICS[metric];
  const name = (seq: number) => route.stops.find((s) => s.seq === seq)?.name ?? '';
  const complete = toSeq !== null && segmentIdx.length > 0;
  // 카드의 숫자는 지도 색 기준과 상관없이 재차인원과 1대당 탑승을 함께 보여 주고, 그래프만 지도 색 기준을 따른다
  const sum = complete ? rangeSummary(route, dayType, hour, segmentIdx, 'onboard') : null;
  const load = complete ? rangeSummary(route, dayType, hour, segmentIdx, 'avgLoad') : null;
  const series = metric === 'onboard' ? sum?.series : load?.series;
  const on = METRICS.onboard;
  const dir = sum?.segments[0]?.dir;

  return (
    <aside className="segment-detail" aria-label="고른 구간 요약">
      <header>
        <div>
          <span className="detail-dir">
            {sum
              ? `${dir ? `${DIR_LABEL[dir]} · ` : ''}구간 ${sum.segments.length}개`
              : '시작 정류장'}
          </span>
          <h3>{complete ? `${name(fromSeq)} → ${name(toSeq!)}` : name(fromSeq)}</h3>
        </div>
        <button type="button" className="close" onClick={onClose} aria-label="선택 지우기">
          ×
        </button>
      </header>

      {!sum ? (
        <p className="detail-when">끝 정류장을 누르면 이 구간 요약이 보여요.</p>
      ) : (
        <>
          <p className="detail-when">
            {DAY_LABEL[dayType]} {formatHour(hour)}
          </p>
          <dl>
            <dt>총 거리</dt>
            <dd>
              {(sum.distanceM / 1000).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}
              <small> km</small>
            </dd>
            <dt>평균 {on.label}</dt>
            <dd>
              {formatNumber(sum.avg)}
              {sum.avg !== null && <small> {on.unit}</small>}
            </dd>
            {/* 구간이 하나면 평균과 같은 값이라 뺀다 */}
            {sum.segments.length > 1 && (
              <>
                <dt>가장 붐비는 구간</dt>
                <dd className="detail-max">
                  {sum.max ? (
                    <>
                      {formatNumber(sum.max.value)}
                      <small> {on.unit}</small>
                      <span>
                        {sum.max.from.name} → {sum.max.to.name}
                      </span>
                    </>
                  ) : (
                    '-'
                  )}
                </dd>
              </>
            )}
            <dt>{METRICS.avgLoad.label}</dt>
            <dd>
              {formatNumber(load?.avg ?? null)}
              {load?.avg != null && <small> {METRICS.avgLoad.unit}</small>}
            </dd>
            <dt>운행횟수</dt>
            <dd>
              {formatNumber(sum.trips)}
              {sum.trips !== null && <small> 회</small>}
            </dd>
          </dl>
          <HourBars
            series={series ?? sum.series}
            hour={hour}
            def={def}
            label={`하루 동안 범위 평균 ${def.label} (${def.unit})`}
            onSelectHour={onSelectHour}
          />
        </>
      )}
    </aside>
  );
}

function HourBars({
  series,
  hour,
  def,
  label,
  onSelectHour,
}: {
  series: (number | null)[];
  hour: number;
  def: MetricDef;
  label: string;
  onSelectHour: (hour: number) => void;
}) {
  const width = 264;
  const height = 72;
  const gap = 2;
  const barW = (width - gap * 23) / 24;
  const max = Math.max(1, ...series.map((v) => v ?? 0));

  return (
    <figure className="hour-bars">
      <figcaption>{label}</figcaption>
      <svg viewBox={`0 0 ${width} ${height + 14}`} role="img" aria-label={`시간대별 ${def.label}`}>
        <line x1={0} x2={width} y1={height} y2={height} className="baseline" />
        {series.map((v, h) => {
          const x = h * (barW + gap);
          const barH = v === null ? 0 : Math.max(v > 0 ? 2 : 0, (v / max) * (height - 4));
          return (
            <g key={h} className="hour-bar" onClick={() => onSelectHour(h)}>
              <rect x={x - gap / 2} y={0} width={barW + gap} height={height} fill="transparent" />
              <rect
                x={x}
                y={height - barH}
                width={barW}
                height={barH}
                rx={Math.min(2, barW / 2)}
                className={h === hour ? 'bar current' : 'bar'}
              />
              <title>
                {formatHour(h)} · {v === null ? '자료 없음' : `${formatNumber(v)} ${def.unit}`}
              </title>
            </g>
          );
        })}
        {[0, 6, 12, 18, 23].map((h) => (
          <text
            key={h}
            x={h === 0 ? 0 : h === 23 ? width : h * (barW + gap) + barW / 2}
            y={height + 12}
            className="tick"
            textAnchor={h === 0 ? 'start' : h === 23 ? 'end' : 'middle'}
          >
            {h}시
          </text>
        ))}
      </svg>
    </figure>
  );
}

/**
 * 지도 바탕을 눌렀을 때만 부른다. Leaflet은 끌어서 옮긴 뒤에는 click을 보내지 않으므로
 * 드래그로는 불리지 않는다. 정류장·선(누를 수 있는 도형)을 누른 click도 지도까지 올라오므로 거른다.
 */
function BlankClick({ onClick }: { onClick: () => void }) {
  useMapEvents({
    click: (e) => {
      const target = e.originalEvent.target as Element | null;
      if (target?.closest('.leaflet-interactive, .leaflet-tooltip')) return;
      onClick();
    },
  });
  return null;
}

/**
 * 결과 창 너비를 끌어서 바꾸면 창 크기는 그대로인 채 지도 칸만 바뀐다. Leaflet은 창 크기 변화만
 * 감지하므로 칸 크기를 직접 지켜보고 다시 맞춘다(안 하면 늘어난 쪽 타일이 비어 보인다).
 */
function FollowSize() {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}
