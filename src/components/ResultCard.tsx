import type { Result } from '../lib/types';

function display(value: number | null, unit: string) {
  return value === null
    ? '미산출'
    : `${value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}${unit}`;
}

export default function ResultCard({ result }: { result: Result }) {
  return (
    <section>
      <h2>청라 중심부 배차 검산 예시</h2>
      <p>평일 08~09시 양방향 · 목표 배차 10분 · 해당 평일 1일 기준</p>
      <dl>
        <dt>예상 추가 승차</dt>
        <dd>{display(result.addedRiders, '건')}</dd>
        <dt>예상 승용차 운행 감소</dt>
        <dd>{display(result.carTripsAvoided, '회')}</dd>
        <dt>탄소 순감축량</dt>
        <dd>{display(result.reducedKg, ' kgCO₂')}</dd>
        <dt>손익분기 운전자 전환율</dt>
        <dd>{display(result.breakEvenRatio === null ? null : 100 * result.breakEvenRatio, '%')}</dd>
      </dl>
    </section>
  );
}
