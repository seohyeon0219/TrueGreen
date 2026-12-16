import { Fragment, useId, useState, type ReactNode } from 'react';
import { formatHour } from '../lib/congestion';
import type { DirectionHeadway } from '../lib/scenario';
import type { AddedBusFuel, Assumption, Assumptions, DayType, RouteData } from '../lib/types';

type Props = {
  assumptions: Assumptions;
  route: RouteData;
  dayType: DayType;
  hour: number;
  addedBusFuel: AddedBusFuel;
  shiftRatio: number;
  // 선택한 범위의 방향별 지금 배차. 탄력성 구간을 고르는 데 쓴다
  headways: DirectionHeadway[];
};

type Period = 'amPeak' | 'offPeak' | 'pmPeak' | 'other';

const num = (v: number, digits = 1) => v.toLocaleString('ko-KR', { maximumFractionDigits: digits });

/** 출처 문장 속 주소를 누를 수 있는 링크로 바꾼다 */
function Linked({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return (
    <>
      {parts.map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer">
            {new URL(part).hostname.replace(/^www\./, '')}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

type Row = {
  key: string;
  name: string;
  value: ReactNode;
  // 값 아래 한 줄: 계산식이 있는 항목만
  formula?: ReactNode;
  source: Assumption;
  provisional?: boolean;
};

export default function AssumptionPanel({
  assumptions: a,
  route,
  dayType,
  hour,
  addedBusFuel,
  shiftRatio,
  headways,
}: Props) {
  // 기본은 접어 두고, 눌러야 계산 근거를 펼친다
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const busG = a.busEmissionFactor.value?.gPerKm ?? null;
  const evG = a.electricBusEmissionFactor.value?.gPerKm ?? null;

  // 지금 시간의 승용차 속도와 배출계수
  const periods = a.carSpeedHours.value;
  const period = periods
    ? ((Object.keys(periods) as Period[]).find((p) => periods[p]?.includes(hour)) ?? null)
    : null;
  const speed = period ? (a.carSpeedKmh.value?.[period] ?? null) : null;
  const formula = a.carEmissionFactor.value?.formula;
  const carG =
    speed !== null && formula ? formula.coefficients.a * speed ** formula.coefficients.b : null;

  const tripM = a.carTripM.value ?? route.avgTripM[dayType];

  // 방향별 지금 배차가 속하는 탄력성 구간
  const bands = a.headwayElasticity.value ?? [];
  const bandOf = (h0: number) =>
    bands.find(
      (b) =>
        (b.minHeadwayMin === null || h0 >= b.minHeadwayMin) &&
        (b.maxHeadwayMin === null ||
          h0 < b.maxHeadwayMin ||
          (b.inclusiveMax && h0 === b.maxHeadwayMin)),
    )?.value;
  const known = headways.filter(
    (h): h is DirectionHeadway & { headwayMin: number } => h.headwayMin !== null,
  );
  const elasticityValues = [...new Set(known.map((h) => bandOf(h.headwayMin)))];
  const elasticityValue = !known.length
    ? '지금 배차를 알 수 없음'
    : elasticityValues.map((e) => (e === undefined ? '없음' : num(e, 2))).join(' / ');

  const rows: Row[] = [
    {
      key: 'added-bus',
      name: '늘린 버스 배출계수',
      value:
        addedBusFuel === 'electric'
          ? evG === null
            ? '값 없음'
            : `${num(evG, 0)} gCO₂/km`
          : busG === null
            ? '값 없음'
            : `${num(busG, 0)} gCO₂/km`,
      source: addedBusFuel === 'electric' ? a.electricBusEmissionFactor : a.busEmissionFactor,
      provisional: addedBusFuel === 'electric',
    },
    {
      key: 'current-bus',
      name: '지금 다니는 버스 배출계수',
      value: busG === null ? '값 없음' : `${num(busG, 0)} gCO₂/km`,
      source: a.busEmissionFactor,
    },
    {
      key: 'car-speed',
      name: '승용차 속도',
      value: speed === null ? '값 없음' : `${num(speed)} km/h`,
      source: a.carSpeedKmh,
    },
    {
      key: 'car-factor',
      name: '승용차 배출계수',
      value: carG === null ? '값 없음' : `${num(carG, 0)} gCO₂/km`,
      formula: formula ? (
        <>
          {num(formula.coefficients.a, 2)} × V<sup>{num(formula.coefficients.b, 4)}</sup>, V ={' '}
          {speed === null ? '?' : num(speed)} km/h
        </>
      ) : undefined,
      source: a.carEmissionFactor,
    },
    {
      key: 'trip',
      name: '대체되는 승용차 거리',
      value: tripM === null ? '값 없음' : `${num(tripM / 1000, 2)} km`,
      source: a.carTripM,
    },
    {
      key: 'elasticity',
      name: '배차간격 탄력성',
      value: elasticityValue,
      source: a.headwayElasticity,
    },
    {
      key: 'shift',
      name: '운전자 전환율',
      value: `${Math.round(shiftRatio * 100)}%`,
      source: a.shiftRatio,
    },
  ];

  return (
    <section className="assumption-panel">
      <h2>
        <button
          type="button"
          className="ap-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
        >
          계산 근거 {open ? '접기' : '보기'}
        </button>
      </h2>
      {open && (
        <div id={bodyId}>
          <p>
            {dayType === 'weekday' ? '평일' : '휴일'} {formatHour(hour)} 결과에 실제로 들어간
            값이에요. 눌러 보면 출처가 나와요.
          </p>
          <ul className="ap-list">
            {rows.map((row) => (
              <li key={row.key}>
                <details>
                  <summary>
                    <span className="ap-name">
                      {row.name}
                      {row.provisional && <span className="ap-provisional">임시값</span>}
                    </span>
                    <span className="ap-value">{row.value}</span>
                    {row.formula && <span className="ap-why">{row.formula}</span>}
                  </summary>
                  <SourceNote item={row.source} />
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function SourceNote({ item }: { item: Assumption }) {
  return (
    <div className="ap-source">
      <p>
        <Linked text={item.source} />
      </p>
    </div>
  );
}
