import { Fragment, type ReactNode } from 'react';
import { formatHour } from '../lib/congestion';
import type { DirectionHeadway } from '../lib/scenario';
import type {
  AddedBusFuel,
  Assumption,
  Assumptions,
  AssumptionStatus,
  DayType,
  RouteData,
} from '../lib/types';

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

const PERIOD_LABEL = {
  amPeak: '오전 첨두',
  offPeak: '낮 비첨두',
  pmPeak: '저녁 첨두',
  other: '그 밖의 시간',
} as const;
type Period = keyof typeof PERIOD_LABEL;

const STATUS_NOTE: Record<AssumptionStatus, string> = {
  실측: '701번 자료로 직접 계산한 값',
  '원문 확인': '출처 원문에서 확인한 값',
  가정: '팀이 정한 가정',
  미확인: '아직 확인하지 못한 값',
};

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
  // 값 아래 한 줄: 이 값이 지금 왜 이렇게 골라졌는지
  why?: ReactNode;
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
  const elasticityWhy = `${known
    .map((h) => `${h.dir === 'up' ? '상행' : '하행'} 지금 ${num(h.headwayMin)}분`)
    .join(', ')}${known.length ? ' 기준. ' : ''}10분 미만 −0.22, 10~50분 −0.46, 50분 초과 −0.58`;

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
      why:
        addedBusFuel === 'electric'
          ? '전기버스. 전력배출계수 ÷ 실주행 전비 ÷ 충전 효율, 속도와 무관한 고정값'
          : 'CNG 버스. 연료 발열량·배출계수 ÷ 실제연비, 속도와 무관한 고정값',
      source: addedBusFuel === 'electric' ? a.electricBusEmissionFactor : a.busEmissionFactor,
      provisional: addedBusFuel === 'electric',
    },
    {
      key: 'current-bus',
      name: '지금 다니는 버스 배출계수',
      value: busG === null ? '값 없음' : `${num(busG, 0)} gCO₂/km`,
      why: '701번 대표 연료 CNG. 증차 연료를 바꿔도 그대로',
      source: a.busEmissionFactor,
    },
    {
      key: 'car-speed',
      name: '승용차 속도',
      value: speed === null ? '값 없음' : `${num(speed)} km/h`,
      why: period
        ? `${formatHour(hour)}은 ${PERIOD_LABEL[period]}${period === 'other' ? '(조사 전체 평균)' : ''}`
        : '이 시간의 구분이 없어요',
      source: a.carSpeedKmh,
    },
    {
      key: 'car-factor',
      name: '승용차 배출계수',
      value: carG === null ? '값 없음' : `${num(carG, 0)} gCO₂/km`,
      why: formula ? (
        <>
          {num(formula.coefficients.a, 2)} × V<sup>{num(formula.coefficients.b, 4)}</sup>, V ={' '}
          {speed === null ? '?' : num(speed)} km/h (중형 휘발유)
        </>
      ) : undefined,
      source: a.carEmissionFactor,
    },
    {
      key: 'trip',
      name: '대체되는 승용차 거리',
      value: tripM === null ? '값 없음' : `${num(tripM / 1000, 2)} km`,
      why: `${dayType === 'weekday' ? '평일' : '휴일'} 701번 승객 평균 승차거리를 그대로 씀`,
      source: a.carTripM,
    },
    {
      key: 'elasticity',
      name: '배차간격 탄력성',
      value: elasticityValue,
      why: elasticityWhy,
      source: a.headwayElasticity,
    },
    {
      key: 'shift',
      name: '운전자 전환율',
      value: `${Math.round(shiftRatio * 100)}%`,
      why: a.shiftRatio.value
        ? `문헌 범위 ${Math.round(a.shiftRatio.value[0] * 100)}~${Math.round(a.shiftRatio.value[1] * 100)}%, 701번 실측값 없음`
        : undefined,
      source: a.shiftRatio,
    },
  ];

  return (
    <section className="assumption-panel">
      <h2>계산에 쓴 가정</h2>
      <p>
        {dayType === 'weekday' ? '평일' : '휴일'} {formatHour(hour)} 결과에 실제로 들어간 값이에요.
        눌러 보면 출처와 한계가 나와요.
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
                {row.why && <span className="ap-why">{row.why}</span>}
              </summary>
              <SourceNote item={row.source} />
            </details>
          </li>
        ))}
      </ul>

      <h3 className="ap-subhead">단순하게 본 점</h3>
      <ul className="ap-simplified">
        <li>버스 배출계수는 속도·승객 수와 상관없이 1km당 같은 값을 써요.</li>
        <li>운전을 그만둔 승객 한 명이 승용차 한 번 운행을 줄인다고 봐요(동승자 없음).</li>
        <li>승용차가 달렸을 거리는 버스 승차거리와 같다고 봐요.</li>
        <li>
          지금 배차는 각 방향 첫 구간의 시간당 운행횟수로 정하고, 새 승객은 바꾼 그 시간에만
          생긴다고 봐요.
        </li>
        <li>
          CNG 버스와 승용차는 달릴 때 나오는 CO₂만 세고, 전기버스는 발전할 때 나오는 CO₂를 세요.
        </li>
      </ul>
    </section>
  );
}

function SourceNote({ item }: { item: Assumption }) {
  return (
    <div className="ap-source">
      <p className="ap-status">
        <strong>{item.status}</strong>: {STATUS_NOTE[item.status]}
      </p>
      <p>
        <Linked text={item.source} />
      </p>
      {item.note && <p className="ap-note">{item.note}</p>}
    </div>
  );
}
