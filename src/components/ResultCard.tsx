import type { Result } from '../lib/types';

function display(value: number | null, unit: string) {
  return value === null
    ? '미산출'
    : `${value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}${unit}`;
}

export type Outcome = { result: Result } | { error: string } | { notice: string };

type Props = {
  title: string;
  caption: string;
  outcome: Outcome;
};

export default function ResultCard({ title, caption, outcome }: Props) {
  const net = 'result' in outcome ? outcome.result.netKg : null;
  const change = net === null || net === 0 ? '변화' : net > 0 ? '증가' : '감축';
  return (
    <section aria-live="polite">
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
          <p>CNG 버스와 중형 휘발유 승용차를 가정한 운행 중 CO₂입니다.</p>
          <dl>
            <dt>예상 추가 승차</dt>
            <dd>{display(outcome.result.addedRiders, '건')}</dd>
            <dt>예상 승용차 운행 감소</dt>
            <dd>{display(outcome.result.carTripsAvoided, '회')}</dd>
            <dt>추가 버스 배출량</dt>
            <dd>{display(outcome.result.addedBusKg, ' kgCO₂')}</dd>
            <dt>승용차 배출 감소량</dt>
            <dd>{display(outcome.result.avoidedCarKg, ' kgCO₂')}</dd>
            <dt>순배출 {change}</dt>
            <dd>{display(net === null ? null : Math.abs(net), ' kgCO₂')}</dd>
            <dt>손익분기 운전자 전환율</dt>
            <dd>
              {display(
                outcome.result.breakEvenRatio === null ? null : 100 * outcome.result.breakEvenRatio,
                '%',
              )}
            </dd>
          </dl>
          {outcome.result.breakEvenOver100 && (
            <p className="result-notice">추가 승객이 모두 운전에서 전환해도 배출량이 늘어납니다.</p>
          )}
        </>
      )}
    </section>
  );
}
