import { breakEvenAt, reducedAt, type BreakEvenLine } from '../lib/breakeven';
import { FUEL_LABEL } from '../lib/fuels';
import type { AddedBusFuel } from '../lib/types';

type Props = {
  // 고른 연료와 비교용 다른 연료. 계산할 수 없는 연료는 빠져 있다
  lines: BreakEvenLine[];
  fuel: AddedBusFuel;
  shiftRatio: number;
  // 문헌에서 흔한 전환율 범위 (assumptions shiftRatio.value)
  typical: [number, number] | null;
  // 계산 결과가 없을 때 보여 줄 문장
  emptyText: string;
};

const FUEL_NAME = FUEL_LABEL;

// SVG 좌표계. 결과 열 너비(약 312px)에 맞춘다
const W = 312;
const H = 196;
const M = { left: 38, right: 40, top: 16, bottom: 28 };
const PW = W - M.left - M.right;
const PH = H - M.top - M.bottom;

const kg = (v: number) =>
  `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('ko-KR', {
    maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 1,
  })}`;
const pct = (r: number) => `${Math.round(r * 100)}%`;

/** 0을 포함하고 보기 좋은 단위로 끊은 세로축 범위 */
function yDomain(lines: BreakEvenLine[]) {
  const values = lines.flatMap((l) => [reducedAt(l, 0), reducedAt(l, 1)]);
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => span / s <= 4) ?? 1000;
  return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
}

export default function BreakEvenChart({ lines, fuel, shiftRatio, typical, emptyText }: Props) {
  const main = lines.find((l) => l.fuel === fuel) ?? null;
  const others = lines.filter((l) => l.fuel !== fuel);

  return (
    <section className="breakeven-chart">
      <h2>전환율에 따른 순감축</h2>
      <p>
        새 승객 중 원래 운전하던 사람이 많을수록 승용차 배출이 더 줄어요. 선이 0을 넘는 곳이
        손익분기예요.
      </p>
      {main ? (
        <Chart main={main} others={others} shiftRatio={shiftRatio} typical={typical} />
      ) : (
        <p className="be-empty">{emptyText}</p>
      )}
    </section>
  );
}

function Chart({
  main,
  others,
  shiftRatio,
  typical,
}: {
  main: BreakEvenLine;
  others: BreakEvenLine[];
  shiftRatio: number;
  typical: [number, number] | null;
}) {
  const { lo, hi, step } = yDomain([main, ...others]);
  const x = (s: number) => M.left + s * PW;
  const y = (v: number) => M.top + ((hi - v) / (hi - lo)) * PH;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 1e6) / 1e6);

  const be = breakEvenAt(main);
  const beVisible = be !== null && be <= 1;
  const now = reducedAt(main, shiftRatio);
  // 오른쪽 끝 연료 이름표. 끝점이 가까우면 위아래로 11px씩 벌린다
  const ends = [main, ...others]
    .map((l) => ({ fuel: l.fuel, y: y(reducedAt(l, 1)) }))
    .sort((p, q) => p.y - q.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 11);
  const endY = (f: AddedBusFuel) => ends.find((e) => e.fuel === f)!.y;

  const summary =
    `${FUEL_NAME[main.fuel]} 버스로 늘릴 때 ` +
    (be === null
      ? '새 승객이 없어 손익분기를 알 수 없어요.'
      : beVisible
        ? `전환율 ${pct(be)}부터 배출이 줄어요.`
        : '전환율 100%여도 배출이 늘어요.') +
    ` 지금 전환율 ${pct(shiftRatio)}에서는 ${kg(now)} kgCO₂예요.`;

  // 선은 늘 오른쪽 위로 올라가므로 점의 왼쪽 위와 오른쪽 아래가 비어 있다.
  // 지금 값은 왼쪽 위에 두고, 왼쪽이나 위에 자리가 없으면 오른쪽 아래로 보낸다
  const nowUpperLeft = x(shiftRatio) - M.left > 72 && y(now) > M.top + 24;
  // 지금 점이 손익분기 근처면 두 이름표가 점 주위에서 겹치므로 손익분기 %를 반대쪽 빈칸으로 비킨다
  const near = beVisible && Math.abs(x(shiftRatio) - x(be)) < 40;
  const beLabel = !beVisible
    ? null
    : !near
      ? { x: x(be), y: y(0) + 16, anchor: 'middle' as const }
      : nowUpperLeft
        ? { x: x(be) + 6, y: y(0) + 16, anchor: 'start' as const }
        : { x: x(be) - 6, y: y(0) - 8, anchor: 'end' as const };

  return (
    <figure className="be-figure">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
        {/* 감축 쪽(0 위)만 옅게 칠해 어느 쪽이 좋은지 알려 준다 */}
        {hi > 0 && (
          <rect
            className="be-gain"
            x={M.left}
            y={y(hi)}
            width={PW}
            height={y(Math.max(lo, 0)) - y(hi)}
          />
        )}
        {typical && (
          <rect
            className="be-typical"
            x={x(typical[0])}
            y={M.top}
            width={x(typical[1]) - x(typical[0])}
            height={PH}
          />
        )}

        {ticks.map((v) => (
          <g key={v}>
            <line
              className={v === 0 ? 'be-zero' : 'be-grid'}
              x1={M.left}
              x2={M.left + PW}
              y1={y(v)}
              y2={y(v)}
            />
            <text className="be-tick" x={M.left - 6} y={y(v)} dy="0.32em" textAnchor="end">
              {v === 0 ? '0' : kg(v)}
            </text>
          </g>
        ))}
        {[0, 0.5, 1].map((s) => (
          <text
            key={s}
            className="be-tick"
            x={x(s)}
            y={H - 10}
            textAnchor={s === 0 ? 'start' : s === 1 ? 'end' : 'middle'}
          >
            {pct(s)}
          </text>
        ))}
        {typical && (
          <text className="be-typical-label" x={x(typical[0]) + 3} y={M.top + 10}>
            흔한 범위
          </text>
        )}
        {/* 어느 쪽이 감축인지: 선이 지나가지 않는 왼쪽 위와 오른쪽 아래에 둔다 */}
        {hi > 0 && (
          <text className="be-side" x={M.left + 5} y={M.top + 11}>
            ↑ 감축
          </text>
        )}
        {lo < 0 && (
          <text className="be-side" x={M.left + PW - 5} y={y(lo) - 5} textAnchor="end">
            ↓ 증가
          </text>
        )}

        {others.map((o) => (
          <g className="be-other" key={o.fuel}>
            <line x1={x(0)} y1={y(reducedAt(o, 0))} x2={x(1)} y2={y(reducedAt(o, 1))} />
            <text x={x(1) + 4} y={endY(o.fuel)} dy="0.32em">
              {FUEL_NAME[o.fuel]}
            </text>
          </g>
        ))}
        <g className="be-main">
          <line x1={x(0)} y1={y(reducedAt(main, 0))} x2={x(1)} y2={y(reducedAt(main, 1))} />
          <text x={x(1) + 4} y={endY(main.fuel)} dy="0.32em">
            {FUEL_NAME[main.fuel]}
          </text>
        </g>

        {beVisible && (
          <g className="be-cross">
            <line x1={x(be)} x2={x(be)} y1={y(0) - 5} y2={y(0) + 5} />
            <text x={beLabel!.x} y={beLabel!.y} textAnchor={beLabel!.anchor}>
              {pct(be)}
            </text>
          </g>
        )}

        <g className="be-now">
          <line x1={x(shiftRatio)} x2={x(shiftRatio)} y1={y(0)} y2={y(now)} />
          <circle cx={x(shiftRatio)} cy={y(now)} r={4.5} />
          <text
            x={x(shiftRatio) + (nowUpperLeft ? -8 : 8)}
            y={y(now) + (nowUpperLeft ? -9 : 16)}
            textAnchor={nowUpperLeft ? 'end' : 'start'}
          >
            지금 {kg(now)}
          </text>
        </g>
      </svg>
      <figcaption>
        <span>
          <i className="be-key be-key-main" />
          {FUEL_NAME[main.fuel]} 버스로 늘릴 때 손익분기{' '}
          <strong>{be === null ? '미산출' : beVisible ? pct(be) : '100% 초과'}</strong>
        </span>
        {others.map((o) => {
          const b = breakEvenAt(o);
          return (
            <span key={o.fuel}>
              <i className="be-key be-key-other" />
              {FUEL_NAME[o.fuel]}이면 {b === null ? '미산출' : b <= 1 ? pct(b) : '100% 초과'}
            </span>
          );
        })}
        <span className="be-unit">세로축은 하루 kgCO₂, 0보다 위가 감축</span>
      </figcaption>
    </figure>
  );
}
