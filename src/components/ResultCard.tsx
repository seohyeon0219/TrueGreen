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
        <dl>
          <dt>예상 추가 승차</dt>
          <dd>{display(outcome.result.addedRiders, '건')}</dd>
          <dt>예상 승용차 운행 감소</dt>
          <dd>{display(outcome.result.carTripsAvoided, '회')}</dd>
          <dt>탄소 순감축량</dt>
          <dd>{display(outcome.result.reducedKg, ' kgCO₂')}</dd>
          <dt>손익분기 운전자 전환율</dt>
          <dd>
            {display(
              outcome.result.breakEvenRatio === null ? null : 100 * outcome.result.breakEvenRatio,
              '%',
            )}
          </dd>
        </dl>
      )}
    </section>
  );
}
