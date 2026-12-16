import type { ReactNode } from 'react';
import type { Assumptions, DayType, RouteData } from '../lib/types';
import { formatHour } from '../lib/congestion';
import { ADDED_BUS_FUELS, FUEL_LABEL, addedBusFactor } from '../lib/fuels';
import {
  canStart,
  currentHeadways,
  headwayRange,
  pickStop,
  stopPlaces,
  completeRange,
  endAlignedSteps,
  updateInput,
  type ScenarioInput,
  type StopPick,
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
const fmtG = (g?: number) =>
  g === undefined ? '값 없음' : `${Math.round(g).toLocaleString('ko-KR')}g`;
const pct = (r: number) => `${Math.round(r * 100)}%`;

// 패널에 보여 줄 미리 정한 구간. 직접 고르기와 역할이 겹치는 '청라 중심부'는 뺐다
// (route.json의 scopes에는 남아 있어 계산·검산에는 쓸 수 있다)
const PANEL_SCOPES = ['all'];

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
          {route.scopes
            .filter((sc) => PANEL_SCOPES.includes(sc.id))
            .map((sc) => (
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
              if (!value.stopRange) set({ stopRange: { fromSeq: null, toSeq: null } });
            }}
          >
            직접 고르기
          </button>
        </div>
        {value.stopRange ? (
          <StopRangePicker
            route={route}
            pick={value.stopRange}
            onChange={(stopRange) => set({ stopRange })}
          />
        ) : (
          <Hint>
            노선 전체에 배차를 늘린 경우를 계산해요. 일부 구간만 바꾸려면 &quot;직접 고르기&quot;를
            누르거나 지도에서 정류장을 눌러 주세요.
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
          {headways.length === 0
            ? '구간을 고르면 이 시간의 운행 횟수가 보여요.'
            : headways.every((h) => h.trips === null)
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
        {value.stopRange && !completeRange(value.stopRange) ? (
          <Hint>시작과 끝 정류장을 고르면 그 구간의 지금 배차에서 시작해요.</Hint>
        ) : range.max === null ? (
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
              alignEnd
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

      <Field label="늘리는 버스">
        <div className="segmented" role="group" aria-label="늘리는 버스">
          {ADDED_BUS_FUELS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={value.addedBusFuel === f}
              onClick={() => set({ addedBusFuel: f })}
            >
              {FUEL_LABEL[f]}
            </button>
          ))}
        </div>
        <Hint>
          {value.addedBusFuel === 'cng' ? (
            <>
              701번과 같은 CNG 버스예요. 1km에{' '}
              <strong>{fmtG(assumptions.busEmissionFactor.value?.gPerKm)}</strong>을 내요.
            </>
          ) : (
            <>
              새로 넣는 버스만 {FUEL_LABEL[value.addedBusFuel]}버스로 계산하고 지금 다니는 버스는
              CNG 그대로예요. 1km에{' '}
              <strong>
                {fmtG(addedBusFactor(assumptions, value.addedBusFuel)?.value?.gPerKm)}
              </strong>
              을 내요({value.addedBusFuel === 'electric' ? '발전' : '수소 생산'} 배출 포함).
            </>
          )}
        </Hint>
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
  pick,
  onChange,
}: {
  route: RouteData;
  pick: StopPick;
  onChange: (pick: StopPick) => void;
}) {
  // 상행·하행 짝 정류장은 한 장소로 묶어 목록에 한 번만 보인다. 방향은 지도 클릭처럼 자동으로 정한다
  const places = stopPlaces(route);
  const placeOf = (seq: number | null) =>
    seq === null ? undefined : places.find((p) => p.members.includes(seq));
  const hasTurnaround = (seq: number) =>
    route.turnarounds.some((t) => t.upStopSeq === seq || t.downStopSeq === seq);

  const startChoices = places.filter((p) => p.members.some((seq) => canStart(route, seq)));
  const startPlace = placeOf(pick.fromSeq);
  // 끝 후보: 시작에서 두 방향 중 하나로 이어지는 장소
  const endChoices =
    pick.fromSeq === null
      ? []
      : places.flatMap((p) => {
          if (p === startPlace) return [];
          const next = pickStop(route, { fromSeq: pick.fromSeq, toSeq: null }, p.seq);
          return next && next.toSeq !== null ? [{ place: p, next }] : [];
        });
  const range = completeRange(pick);

  return (
    <div className="stop-range">
      <label className="stop-select">
        <span>시작</span>
        <select
          value={startPlace?.seq ?? ''}
          onChange={(e) => {
            const next = pickStop(route, null, Number(e.target.value));
            if (next) onChange(next);
          }}
        >
          <option value="" disabled>
            시작 정류장 선택
          </option>
          {startChoices.map((p) => (
            <option key={p.seq} value={p.seq}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="stop-select">
        <span>끝</span>
        <select
          value={placeOf(pick.toSeq)?.seq ?? ''}
          disabled={pick.fromSeq === null}
          onChange={(e) => {
            const hit = endChoices.find((c) => c.place.seq === Number(e.target.value));
            if (hit) onChange(hit.next);
          }}
        >
          <option value="" disabled>
            {pick.fromSeq === null ? '시작을 먼저 골라 주세요' : '끝 정류장 선택'}
          </option>
          {endChoices.map(({ place }) => (
            <option key={place.seq} value={place.seq}>
              {place.name}
            </option>
          ))}
        </select>
      </label>
      <Hint>
        {pick.fromSeq === null
          ? '시작 정류장을 고르거나 지도에서 정류장을 눌러 주세요.'
          : pick.toSeq === null
            ? '끝 정류장을 고르거나 지도에서 눌러 주세요. 끝이 시작보다 앞쪽이면 반대 방향으로 이어져요.'
            : '고른 방향만 승객을 태우고, 돌아오는 길은 빈 차로 계산해요. 지도에서 정류장을 다시 누르면 새 시작이 돼요.'}
        {range &&
          (!hasTurnaround(range.fromSeq) || !hasTurnaround(range.toSeq)) &&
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
  // 눈금을 오른쪽 끝(max)에서부터 세어, 끝까지 밀면 max와 정확히 같아지게 한다.
  // max가 step 단위로 딱 떨어지지 않을 때(예: 10.43분) 쓴다.
  alignEnd?: boolean;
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
  alignEnd,
}: SliderProps) {
  const pos = (v: number) => `${((v - min) / (max - min || 1)) * 100}%`;
  // alignEnd: 기본 슬라이더는 min에서 step씩 세므로 max가 눈금에 없으면 끝에 닿지 않는다.
  // 0..n 칸으로 바꿔 n칸째를 max에 둔다. 나머지 칸은 저장값(0.1분 단위)과 같은 눈금이다.
  const { n, toIndex, fromIndex } = endAlignedSteps(min, max, step);
  const fill = alignEnd ? `${(toIndex(value) / n) * 100}%` : pos(value);
  return (
    <div className="slider">
      <div className="slider-track" aria-hidden>
        {band && (
          <span
            className="slider-band"
            style={{ left: pos(band.from), width: `calc(${pos(band.to)} - ${pos(band.from)})` }}
          />
        )}
        <span className="slider-fill" style={{ width: fill }} />
        {marker !== undefined && <span className="slider-marker" style={{ left: pos(marker) }} />}
      </div>
      <input
        type="range"
        min={alignEnd ? 0 : min}
        max={alignEnd ? n : max}
        step={alignEnd ? 1 : step}
        value={alignEnd ? toIndex(value) : value}
        onChange={(e) => {
          const v = Number(e.target.value);
          onChange(alignEnd ? fromIndex(v) : v);
        }}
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
