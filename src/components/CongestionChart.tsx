import { useEffect, useMemo, useState } from 'react';
import type { DayType, RouteData } from '../lib/types';
import {
  LEVEL_COLORS,
  METRICS,
  formatHour,
  formatNumber,
  hourlyGrid,
  levelLabel,
  levelOf,
  type CongestionMetric,
} from '../lib/congestion';

type Dir = 'up' | 'down';
const DIR_LABEL: Record<Dir, string> = { up: '상행', down: '하행' };
const DAY_LABEL: Record<DayType, string> = { weekday: '평일', holiday: '휴일' };
// 시간 머리글은 3시간마다만 숫자를 쓴다. 나머지는 칸만 두고 마우스를 올리면 보인다
const HOUR_TICK = 3;

type Props = {
  route: RouteData;
  dayType: DayType;
  hour: number;
  onHourChange: (hour: number) => void;
  metric: CongestionMetric;
  // 지도에서 상세를 연 구간. 차트 칸을 누르면 그 구간을 연다
  selectedSegment: number | null;
  onSelectSegment: (idx: number) => void;
  // 시나리오에서 고른 시작~끝 구간과 그 방향. 있으면 나머지 줄은 흐리게 그린다
  highlightSegments?: ReadonlySet<number>;
  pickedDir?: Dir | null;
};

type Hover = { idx: number; hour: number; x: number; y: number };

/**
 * 시간대별 구간 혼잡도. 줄은 한 방향의 구간(정류장 순서), 칸은 0~23시,
 * 칸 색은 지도와 같은 파랑 단계다. 지도가 한 시간대의 전체 노선을 보여 준다면,
 * 이 차트는 하루 동안 어느 구간이 언제 붐비는지를 한눈에 보여 준다.
 */
export default function CongestionChart({
  route,
  dayType,
  hour,
  onHourChange,
  metric,
  selectedSegment,
  onSelectSegment,
  highlightSegments,
  pickedDir,
}: Props) {
  const def = METRICS[metric];
  const selectedDir = route.segments.find((s) => s.idx === selectedSegment)?.dir ?? null;
  const [dir, setDir] = useState<Dir>(pickedDir ?? 'up');

  // 시작~끝을 고르거나 지도에서 구간을 누르면 그 방향으로 차트를 돌린다
  useEffect(() => {
    if (pickedDir) setDir(pickedDir);
  }, [pickedDir]);
  useEffect(() => {
    if (selectedDir && (!pickedDir || pickedDir === selectedDir)) setDir(selectedDir);
  }, [selectedDir, selectedSegment, pickedDir]);

  const rows = useMemo(
    () => hourlyGrid(route, dayType, dir, metric),
    [route, dayType, dir, metric],
  );
  const [hover, setHover] = useState<Hover | null>(null);
  const hoverRow = hover ? rows.find((r) => r.segment.idx === hover.idx) : undefined;

  const columns = `minmax(140px, 220px) repeat(24, minmax(14px, 1fr))`;
  const selectedRow = rows.findIndex((r) => r.segment.idx === selectedSegment);

  // 빈 칸이 왜 비었는지 차트 아래에 적는다. 운행이 아예 없는 시간과, 운행은 있지만 값이 없는 구간
  const idleHours = Array.from({ length: 24 }, (_, h) => h).filter((h) =>
    rows.every((r) => r.trips[h] === 0),
  );
  const noDataRows = rows.filter(
    (r) => r.trips.some((t) => t > 0) && r.values.every((v, h) => r.trips[h] === 0 || v === null),
  );

  return (
    <section className="congestion-chart" aria-labelledby="congestion-chart-title">
      <div className="chart-head">
        <div>
          <h2 id="congestion-chart-title">시간대별 구간 혼잡도</h2>
          <p className="chart-sub">
            {DAY_LABEL[dayType]} {DIR_LABEL[dir]} · {def.label}({def.unit}) · 칸을 누르면 지도에서
            그 시간과 구간을 보여 줘요.
          </p>
        </div>
        <div className="segmented" role="group" aria-label="차트 방향">
          {(['up', 'down'] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={dir === d}
              disabled={!!pickedDir && pickedDir !== d}
              title={
                pickedDir && pickedDir !== d
                  ? '고른 구간이 다른 방향이라 바꿀 수 없어요'
                  : undefined
              }
              onClick={() => setDir(d)}
            >
              {DIR_LABEL[d]}
            </button>
          ))}
        </div>
      </div>

      <ul className="chart-legend" aria-label="범례">
        {LEVEL_COLORS.map((c, i) => (
          <li key={c}>
            <span className="chart-swatch" style={{ background: c }} aria-hidden />
            {levelLabel(i, def)}
          </li>
        ))}
        <li>
          <span className="chart-swatch chart-swatch-nodata" aria-hidden />
          자료 없음
        </li>
        <li>
          <span className="chart-swatch chart-swatch-none" aria-hidden />
          운행 없음
        </li>
      </ul>
      {(idleHours.length > 0 || noDataRows.length > 0) && (
        <p className="chart-note">
          {idleHours.length > 0 && (
            <>
              빈 칸: {hourRanges(idleHours)}에는 이 방향 버스가 다니지 않아요. 첫차·막차 시간이 걸친
              칸도 일부 구간만 비어 있어요.{' '}
            </>
          )}
          {noDataRows.length > 0 && (
            <>
              빗금: {noDataRows.map((r) => `${r.from.name} → ${r.to.name}`).join(', ')} 구간은
              버스는 다니지만 원본 자료에 {def.label} 값이 없어요.
            </>
          )}
        </p>
      )}

      <div className="heatmap-scroll">
        <div
          className="heatmap"
          style={{ gridTemplateColumns: columns }}
          onMouseLeave={() => setHover(null)}
        >
          <span className="heatmap-corner" aria-hidden />
          {Array.from({ length: 24 }, (_, h) => (
            <button
              key={`h${h}`}
              type="button"
              className={`heatmap-hour${h === hour ? ' is-current' : ''}`}
              style={{ gridColumn: h + 2, gridRow: 1 }}
              aria-label={`${formatHour(h)} 보기`}
              aria-pressed={h === hour}
              onClick={() => onHourChange(h)}
            >
              {h % HOUR_TICK === 0 || h === hour ? h : ''}
            </button>
          ))}

          {rows.map((r, i) => {
            const muted = !!highlightSegments && !highlightSegments.has(r.segment.idx);
            const label = `${r.from.name} → ${r.to.name}`;
            return (
              <div key={r.segment.idx} className="heatmap-row" style={{ display: 'contents' }}>
                <button
                  type="button"
                  className={`heatmap-label${muted ? ' is-muted' : ''}${
                    r.segment.idx === selectedSegment ? ' is-selected' : ''
                  }`}
                  style={{ gridColumn: 1, gridRow: i + 2 }}
                  title={label}
                  onClick={() => onSelectSegment(r.segment.idx)}
                >
                  {label}
                </button>
                {r.values.map((v, h) => {
                  const level = levelOf(v, def.thresholds);
                  const ran = r.trips[h] > 0;
                  const kind = level !== null ? '' : ran ? ' is-nodata' : ' is-none';
                  return (
                    <span
                      key={h}
                      className={`heatmap-cell${kind}${muted ? ' is-muted' : ''}`}
                      style={{
                        gridColumn: h + 2,
                        gridRow: i + 2,
                        background: level !== null ? LEVEL_COLORS[level] : undefined,
                      }}
                      onMouseEnter={(e) => {
                        const box = e.currentTarget.getBoundingClientRect();
                        const frame = e.currentTarget.closest('.heatmap')!.getBoundingClientRect();
                        setHover({
                          idx: r.segment.idx,
                          hour: h,
                          x: box.left - frame.left + box.width / 2,
                          y: box.top - frame.top,
                        });
                      }}
                      onClick={() => {
                        onHourChange(h);
                        onSelectSegment(r.segment.idx);
                      }}
                    />
                  );
                })}
              </div>
            );
          })}

          {/* 지금 고른 시간대 열과 지도에서 연 구간 줄을 테두리로 표시한다 */}
          <span
            className="heatmap-frame heatmap-frame-hour"
            style={{ gridColumn: hour + 2, gridRow: `1 / ${rows.length + 2}` }}
            aria-hidden
          />
          {selectedRow >= 0 && (
            <span
              className="heatmap-frame heatmap-frame-row"
              style={{ gridColumn: '1 / -1', gridRow: selectedRow + 2 }}
              aria-hidden
            />
          )}

          {hover && hoverRow && (
            <div
              className="heatmap-tip"
              role="tooltip"
              // 오른쪽 끝 칸에서는 말풍선을 왼쪽으로 붙여 차트 밖으로 넘치지 않게 한다
              style={{
                left: hover.x,
                top: hover.y,
                transform: `translate(${hover.hour >= 18 ? '-100%' : hover.hour <= 3 ? '0' : '-50%'}, calc(-100% - 6px))`,
              }}
            >
              <strong>
                {hoverRow.from.name} → {hoverRow.to.name}
              </strong>
              <span>
                {DAY_LABEL[dayType]} {formatHour(hover.hour)}
              </span>
              {hoverRow.trips[hover.hour] > 0 ? (
                <span>
                  {def.label} {formatNumber(hoverRow.values[hover.hour])}
                  {hoverRow.values[hover.hour] === null ? '' : ` ${def.unit}`} · 운행{' '}
                  {formatNumber(hoverRow.trips[hover.hour])}회
                </span>
              ) : (
                <span>운행 기록 없음</span>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** [2, 3, 5] → "2~3시, 5시" */
function hourRanges(hours: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < hours.length; i++) {
    const start = hours[i];
    while (i + 1 < hours.length && hours[i + 1] === hours[i] + 1) i++;
    parts.push(start === hours[i] ? `${start}시` : `${start}~${hours[i]}시`);
  }
  return parts.join(', ');
}
