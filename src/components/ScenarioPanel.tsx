import type { ReactNode } from 'react';
import type { Assumptions, DayType, RouteData } from '../lib/types';
import { formatHour } from '../lib/congestion';
import {
  currentHeadways,
  directionStops,
  headwayRange,
  updateInput,
  type ScenarioInput,
} from '../lib/scenario';

const DAY_LABEL: Record<DayType, string> = { weekday: '평일', holiday: '휴일' };
const DIR_LABEL = { up: '상행', down: '하행' } as const;

type Props = {
  route: RouteData;
  assumptions: Assumptions;
  value: ScenarioInput;
  onChange: (next: ScenarioInput) => void;
};

const fmtMin = (m: number) => `${m.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}분`;
const fmtTrips = (n: number) => n.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
const pct = (r: number) => `${Math.round(r * 100)}%`;

export default function ScenarioPanel({ route, assumptions, value, onChange }: Props) {
  const set = (patch: Partial<ScenarioInput>) =>
    onChange(updateInput(route, assumptions, value, patch));

  const headways = currentHeadways(
    route,
    value.dayType,
    value.hour,
    value.scopeId,
    value.stopRange,
  );
  const range = headwayRange(assumptions, headways);
  const shift = assumptions.shiftRatio;
  const [typicalLow, typicalHigh] = shift.value ?? [shift.slider.default, shift.slider.default];
  const publishedHeadway = route.headwayMin[value.dayType];

  return (
    <section className="scenario" aria-label="시나리오 설정">
      <Field label="요일">
        <div className="segmented" role="group" aria-label="요일">
          {(Object.keys(DAY_LABEL) as DayType[]).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={value.dayType === d}
              onClick={() => set({ dayType: d })}
            >
              {DAY_LABEL[d]}
            </button>
          ))}
        </div>
        <Hint>
          {publishedHeadway === null
            ? '휴일 공표 배차 자료가 없어 실제 운행 기록으로 계산해요.'
            : `공표 배차는 하루 평균 ${fmtMin(publishedHeadway)} 간격이에요.`}
        </Hint>
      </Field>

      <Field label="적용 구간">
        <div className="segmented" role="group" aria-label="적용 구간">
          {route.scopes.map((sc) => (
            <button
              key={sc.id}
              type="button"
              aria-pressed={!value.stopRange && value.scopeId === sc.id}
              onClick={() => set({ scopeId: sc.id, stopRange: null })}
            >
              {sc.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={value.stopRange !== null}
            onClick={() => {
              if (value.stopRange) return;
              const up = directionStops(route, 'up');
              set({ stopRange: { fromSeq: up[0], toSeq: up[up.length - 1] } });
            }}
          >
            직접 고르기
          </button>
        </div>
        {value.stopRange ? (
          <StopRangePicker
            route={route}
            range={value.stopRange}
            onChange={(stopRange) => set({ stopRange })}
          />
        ) : (
          <Hint>
            고른 구간만 진하게 보여요. 시작·끝 정류장을 정하려면 &quot;직접 고르기&quot;를 눌러
            주세요.
          </Hint>
        )}
      </Field>

      <Field label="시간대" output={formatHour(value.hour)}>
        <Slider
          min={0}
          max={23}
          step={1}
          value={value.hour}
          onChange={(hour) => set({ hour })}
          ariaLabel="시간대"
          valueText={formatHour(value.hour)}
          ticks={[0, 6, 12, 18, 23].map((h) => ({ at: h, label: `${h}시` }))}
        />
        <Hint>
          {headways.every((h) => h.trips === null)
            ? '이 시간에는 운행 기록이 없어요.'
            : headways
                .map(
                  (h) =>
                    `${DIR_LABEL[h.dir]} ${h.trips === null ? '기록 없음' : `${fmtTrips(h.trips)}회`}`,
                )
                .join(', ') + ' 운행해요(6월 평균).'}
        </Hint>
      </Field>

      <Field
        label="목표 배차 간격"
        output={fmtMin(value.newHeadwayMin)}
        onReset={
          range.max !== null && !range.locked && value.newHeadwayMin !== range.max
            ? () => set({ newHeadwayMin: range.max! })
            : undefined
        }
      >
        {range.max === null ? (
          <Hint>운행 기록이 없는 시간이라 배차를 바꿔 볼 수 없어요.</Hint>
        ) : range.locked ? (
          <Hint>
            지금도 {fmtMin(range.max)} 간격이라 더 줄일 수 없어요. 증차 하한은 {fmtMin(range.min)}
            이에요.
          </Hint>
        ) : (
          <>
            <Slider
              min={range.min}
              max={range.max}
              step={0.1}
              value={value.newHeadwayMin}
              onChange={(m) => set({ newHeadwayMin: m })}
              ariaLabel="목표 배차 간격"
              valueText={fmtMin(value.newHeadwayMin)}
              marker={range.max}
              ticks={[
                { at: range.min, label: fmtMin(range.min) },
                { at: range.max, label: fmtMin(range.max) },
              ]}
            />
            <Hint>
              오른쪽 끝이 지금 배차예요. 왼쪽으로 줄일수록 버스가 자주 와요. 하한{' '}
              {fmtMin(range.min)}은 701번 공표 배차(8~20분)의 최소값이에요.
            </Hint>
          </>
        )}
      </Field>

      <Field
        label="승용차 운전자 전환율"
        output={pct(value.shiftRatio)}
        onReset={
          value.shiftRatio !== shift.slider.default
            ? () => set({ shiftRatio: shift.slider.default })
            : undefined
        }
      >
        <Slider
          min={shift.slider.min}
          max={shift.slider.max}
          step={0.01}
          value={value.shiftRatio}
          onChange={(r) => set({ shiftRatio: r })}
          ariaLabel="승용차 운전자 전환율"
          valueText={pct(value.shiftRatio)}
          band={{ from: typicalLow, to: typicalHigh }}
          ticks={[
            { at: 0, label: '0%' },
            { at: 1, label: '100%' },
          ]}
        />
        <Hint>
          새로 탄 승객 중 원래 직접 운전하던 사람의 비율이에요. 해외 배차 개선 사례는 보통{' '}
          <strong>
            {pct(typicalLow)}~{pct(typicalHigh)}
          </strong>
          예요(TCRP Report 95). 701번 실측값은 아직 없어요.
        </Hint>
      </Field>
    </section>
  );
}

function StopRangePicker({
  route,
  range,
  onChange,
}: {
  route: RouteData;
  range: { fromSeq: number; toSeq: number };
  onChange: (range: { fromSeq: number; toSeq: number }) => void;
}) {
  const bySeq = new Map(route.stops.map((s) => [s.seq, s.name]));
  const dir = directionStops(route, 'up').slice(0, -1).includes(range.fromSeq) ? 'up' : 'down';
  const stops = directionStops(route, dir);
  const startIdx = stops.indexOf(range.fromSeq);
  const hasTurnaround = (seq: number) =>
    route.turnarounds.some((t) => t.upStopSeq === seq || t.downStopSeq === seq);

  const setDir = (d: 'up' | 'down') => {
    const list = directionStops(route, d);
    onChange({ fromSeq: list[0], toSeq: list[list.length - 1] });
  };
  const setStart = (seq: number) => {
    const list = stops.slice(stops.indexOf(seq) + 1);
    onChange({
      fromSeq: seq,
      toSeq: list.includes(range.toSeq) ? range.toSeq : list[list.length - 1],
    });
  };

  return (
    <div className="stop-range">
      <div className="segmented" role="group" aria-label="운행 방향">
        {(['up', 'down'] as const).map((d) => (
          <button key={d} type="button" aria-pressed={dir === d} onClick={() => setDir(d)}>
            {DIR_LABEL[d]}
          </button>
        ))}
      </div>
      <label className="stop-select">
        <span>시작</span>
        <select value={range.fromSeq} onChange={(e) => setStart(Number(e.target.value))}>
          {stops.slice(0, -1).map((seq) => (
            <option key={seq} value={seq}>
              {bySeq.get(seq)}
            </option>
          ))}
        </select>
      </label>
      <label className="stop-select">
        <span>끝</span>
        <select
          value={range.toSeq}
          onChange={(e) => onChange({ fromSeq: range.fromSeq, toSeq: Number(e.target.value) })}
        >
          {stops.slice(startIdx + 1).map((seq) => (
            <option key={seq} value={seq}>
              {bySeq.get(seq)}
            </option>
          ))}
        </select>
      </label>
      <Hint>
        지도에서 정류장을 눌러도 돼요. 처음 누른 곳이 시작, 다음에 누른 곳이 끝이에요. 고른 방향만
        승객을 태우고, 돌아오는 길은 빈 차로 계산해요.
        {(!hasTurnaround(range.fromSeq) || !hasTurnaround(range.toSeq)) &&
          ' 양 끝 중 회차 거리 자료가 없는 정류장이 있어 추가 버스 거리와 탄소는 미산출로 나와요.'}
      </Hint>
    </div>
  );
}

function Field({
  label,
  output,
  onReset,
  children,
}: {
  label: string;
  output?: string;
  onReset?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <div className="field-head">
        <span className="field-label">{label}</span>
        {onReset && (
          <button type="button" className="field-reset" onClick={onReset}>
            기본값
          </button>
        )}
        {output && <output className="field-output">{output}</output>}
      </div>
      {children}
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="field-hint">{children}</p>;
}

type SliderProps = {
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  ariaLabel: string;
  valueText: string;
  band?: { from: number; to: number };
  marker?: number;
  ticks?: { at: number; label: string }[];
};

function Slider({
  min,
  max,
  step,
  value,
  onChange,
  ariaLabel,
  valueText,
  band,
  marker,
  ticks,
}: SliderProps) {
  const pos = (v: number) => `${((v - min) / (max - min || 1)) * 100}%`;
  return (
    <div className="slider">
      <div className="slider-track" aria-hidden>
        {band && (
          <span
            className="slider-band"
            style={{ left: pos(band.from), width: `calc(${pos(band.to)} - ${pos(band.from)})` }}
          />
        )}
        <span className="slider-fill" style={{ width: pos(value) }} />
        {marker !== undefined && <span className="slider-marker" style={{ left: pos(marker) }} />}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={ariaLabel}
        aria-valuetext={valueText}
      />
      {ticks && (
        <div className="slider-ticks" aria-hidden>
          {ticks.map((t) => (
            <span key={t.at} style={{ left: pos(t.at) }}>
              {t.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
