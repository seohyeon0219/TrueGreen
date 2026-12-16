import { FUEL_LABEL } from '../lib/fuels';
import type { AddedBusFuel, Result } from '../lib/types';

export type Outcome = { result: Result } | { error: string } | { notice: string };

type Props = {
  title: string;
  caption: string;
  outcome: Outcome;
  // 시나리오에서 고른 운전자 전환율(0~1). 손익분기와 견주어 보여 준다
  shiftRatio: number;
  addedBusFuel: AddedBusFuel;
};

const kg = (value: number) =>
  value.toLocaleString('ko-KR', {
    maximumFractionDigits: value >= 100 ? 0 : 1,
    minimumFractionDigits: value >= 100 ? 0 : 1,
  });
const count = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
const percent = (ratio: number) => `${Math.round(ratio * 100).toLocaleString('ko-KR')}%`;

function show(value: number | null, format: (v: number) => string, unit: string) {
  return value === null ? <span className="rc-missing">미산출</span> : `${format(value)}${unit}`;
}

/** 순배출 변화를 한 문장으로. 감축이면 초록, 증가면 적갈색으로 칠한다 */
function Headline({ result }: { result: Result }) {
  const { reducedKg, baselineKg, addedTrips } = result;
  if (addedTrips === 0) {
    return (
      <p className="rc-headline rc-flat">
        목표 배차가 지금과 같아서 늘어나는 운행이 없어요. 왼쪽에서 목표 배차를 줄여 보세요.
      </p>
    );
  }
  if (reducedKg === null) {
    return (
      <p className="rc-headline rc-flat">
        이 시간대는 승객 자료가 없어 감축량을 계산하지 못했어요.
      </p>
    );
  }
  const down = reducedKg > 0;
  const share = baselineKg ? Math.abs(reducedKg) / baselineKg : null;
  return (
    <p className={`rc-headline ${down ? 'rc-down' : 'rc-up'}`}>
      <span className="rc-amount">
        {kg(Math.abs(reducedKg))}
        <small> kgCO₂</small>
      </span>
      <span className="rc-verb">{reducedKg === 0 ? '그대로예요' : down ? '줄어요' : '늘어요'}</span>
      {share !== null && reducedKg !== 0 && (
        <span className="rc-share">
          원래 배출량보다 {percent(share)} {down ? '적어요' : '많아요'}
        </span>
      )}
    </p>
  );
}

/**
 * 원래와 변경 후를 같은 눈금의 막대 두 개로 비교한다.
 * 원래 = 지금 버스 + 버스로 옮겨 올 승용차, 변경 후 = 지금 버스 + 늘린 버스.
 * 두 막대가 '지금 버스'를 공유하므로 오른쪽 조각끼리만 견주면 된다.
 */
function Comparison({ result, fuel }: { result: Result; fuel: AddedBusFuel }) {
  const { currentBusKg, avoidedCarKg, addedBusKg, baselineKg, afterKg } = result;
  const scale = Math.max(baselineKg ?? 0, afterKg ?? 0) || 1;
  const w = (v: number | null) => `${((v ?? 0) / scale) * 100}%`;
  const rows = [
    {
      key: 'before',
      label: '원래',
      total: baselineKg,
      extra: avoidedCarKg,
      extraClass: 'rc-seg-car',
    },
    { key: 'after', label: '변경 후', total: afterKg, extra: addedBusKg, extraClass: 'rc-seg-bus' },
  ];
  return (
    <figure className="rc-compare">
      <figcaption className="rc-compare-head">
        <span>비교 배출량</span>
        <span>kgCO₂</span>
      </figcaption>
      {rows.map((row) => (
        <div className="rc-row" key={row.key}>
          <span className="rc-row-label">{row.label}</span>
          <span
            className="rc-bar"
            role="img"
            aria-label={`${row.label} ${row.total === null ? '미산출' : `${kg(row.total)} kgCO₂`}`}
          >
            {/* 합계를 못 구한 막대는 일부만 그리면 작아 보이므로 비워 둔다 */}
            {row.total !== null && (
              <>
                <span className="rc-seg rc-seg-base" style={{ width: w(currentBusKg) }} />
                <span className={`rc-seg ${row.extraClass}`} style={{ width: w(row.extra) }} />
              </>
            )}
          </span>
          <span className="rc-row-value">{show(row.total, kg, '')}</span>
        </div>
      ))}
      <ul className="rc-legend">
        <li>
          <i className="rc-seg-base" />
          지금 버스 {currentBusKg !== null && kg(currentBusKg)}
        </li>
        <li>
          <i className="rc-seg-car" />
          버스로 옮겨 올 승용차 {avoidedCarKg !== null && kg(avoidedCarKg)}
        </li>
        <li>
          <i className="rc-seg-bus" />
          {fuel === 'cng' ? '늘린 버스' : `늘린 ${FUEL_LABEL[fuel]}버스`}{' '}
          {addedBusKg !== null && kg(addedBusKg)}
        </li>
      </ul>
    </figure>
  );
}

/** 늘린 버스 배출을 메우려면 새 승객 중 몇 %가 운전을 그만둬야 하는지 */
function BreakEven({ result, shiftRatio }: { result: Result; shiftRatio: number }) {
  const { breakEvenRatio, breakEvenOver100 } = result;
  let note: string;
  if (breakEvenOver100)
    note = '새 승객이 모두 운전을 그만두고 버스로 와도 늘린 버스 배출을 메우지 못해요.';
  else if (breakEvenRatio === null) note = '새 승객 수를 계산하지 못해 손익분기를 알 수 없어요.';
  else if (shiftRatio >= breakEvenRatio)
    note = `지금 가정한 전환율 ${percent(shiftRatio)}이면 이 선을 넘어서 배출이 줄어요.`;
  else
    note = `지금 가정한 전환율 ${percent(shiftRatio)}로는 모자라요. 이보다 많이 옮겨 와야 줄어요.`;
  return (
    <div className="rc-breakeven">
      <div className="rc-breakeven-line">
        <span>손익분기 전환율</span>
        <strong>
          {breakEvenRatio !== null
            ? percent(breakEvenRatio)
            : breakEvenOver100
              ? '100% 초과'
              : '미산출'}
        </strong>
      </div>
      <p>{note}</p>
    </div>
  );
}

export default function ResultCard({ title, caption, outcome, shiftRatio, addedBusFuel }: Props) {
  return (
    <section className="result-card" aria-live="polite">
      <h2>{title}</h2>
      <p>{caption}</p>
      {'notice' in outcome ? (
        <p className="result-notice" role="status">
          {outcome.notice}
        </p>
      ) : 'error' in outcome ? (
        <p className="result-error" role="alert">
          {outcome.error}
        </p>
      ) : (
        <>
          <Headline result={outcome.result} />
          <Comparison result={outcome.result} fuel={addedBusFuel} />
          {outcome.result.addedTrips !== 0 && (
            <BreakEven result={outcome.result} shiftRatio={shiftRatio} />
          )}
          <dl className="rc-details">
            <dt>늘어나는 운행</dt>
            <dd>{show(outcome.result.addedTrips, count, '회')}</dd>
            <dt>늘어나는 버스 주행</dt>
            <dd>{show(outcome.result.addedBusKm, count, ' km')}</dd>
            <dt>새로 타는 승객</dt>
            <dd>{show(outcome.result.addedRiders, count, '건')}</dd>
            <dt>줄어드는 승용차 운행</dt>
            <dd>{show(outcome.result.carTripsAvoided, count, '회')}</dd>
          </dl>
          <p className="rc-footnote">
            {addedBusFuel === 'cng'
              ? 'CNG 버스와 중형 휘발유 승용차를 가정한 운행 중 CO₂예요.'
              : `지금 버스는 CNG, 늘린 버스는 ${FUEL_LABEL[addedBusFuel]}버스(${addedBusFuel === 'electric' ? '발전' : '수소 생산'} 배출 포함), 승용차는 중형 휘발유로 계산했어요.`}{' '}
            늘린 버스는 출발점으로 돌아오는 거리까지 넣었어요.
          </p>
        </>
      )}
    </section>
  );
}
