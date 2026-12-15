import route from './data/route.json';
import assumptions from './data/assumptions.json';
import { useMemo, useState } from 'react';
import { simulate } from './lib/simulate';
import { formatHour, type CongestionMetric } from './lib/congestion';
import {
  clampHeadway,
  completeRange,
  currentHeadways,
  headwayRange,
  pickStop,
  updateInput,
  selectedSegments,
  toScenario,
  type ScenarioInput,
} from './lib/scenario';
import type { Assumptions, RouteData, SimulationRoute } from './lib/types';
import MapView from './components/MapView';
import CongestionChart from './components/CongestionChart';
import ScenarioPanel from './components/ScenarioPanel';
import ResultCard, { type Outcome } from './components/ResultCard';
import BreakEvenChart from './components/BreakEvenChart';
import AssumptionPanel from './components/AssumptionPanel';

const ROUTE = route as RouteData;
const ASSUMPTIONS = assumptions as Assumptions;

// 처음 화면: README 예시 화면과 같은 청라 중심부 평일 08시.
// 목표 배차 시작값은 assumptions.json 규칙대로 지금 배차(가장 긴 H0)로 둔다.
function initialInput(): ScenarioInput {
  const base = { dayType: 'weekday', hour: 8, scopeId: 'cheongna-core', stopRange: null } as const;
  const range = headwayRange(
    ASSUMPTIONS,
    currentHeadways(ROUTE, base.dayType, base.hour, base.scopeId),
  );
  return {
    ...base,
    newHeadwayMin: clampHeadway(range.max ?? range.min, range),
    shiftRatio: ASSUMPTIONS.shiftRatio.slider.default,
  };
}

export default function App() {
  const [input, setInput] = useState<ScenarioInput>(initialInput);

  const outcome = useMemo((): Outcome => {
    // 직접 고르기에서 끝 정류장을 아직 고르지 않았으면 계산하지 않는다
    if (input.stopRange && !completeRange(input.stopRange)) {
      return {
        notice:
          input.stopRange.fromSeq === null
            ? '시작 정류장과 끝 정류장을 고르면 계산해요.'
            : '끝 정류장을 고르면 계산해요.',
      };
    }
    try {
      return { result: simulate(route as SimulationRoute, ASSUMPTIONS, toScenario(input)) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : '계산할 수 없는 조건이에요.' };
    }
  }, [input]);

  const scope = ROUTE.scopes.find((s) => s.id === input.scopeId);
  const activeSegments = useMemo(
    () => new Set(selectedSegments(ROUTE, input.scopeId, input.stopRange).map((s) => s.idx)),
    [input.scopeId, input.stopRange],
  );
  const stopName = (seq: number) => ROUTE.stops.find((s) => s.seq === seq)?.name ?? '';
  const picked = completeRange(input.stopRange);
  const areaLabel = picked
    ? `${stopName(picked.fromSeq)} → ${stopName(picked.toSeq)}`
    : input.stopRange
      ? '직접 고른 구간'
      : (scope?.label ?? '');

  // 지도 색으로 쓸 값과 상세를 연 구간. 지도와 아래 혼잡도 차트가 함께 쓴다
  const [metric, setMetric] = useState<CongestionMetric>('onboard');
  const [selectedSegment, setSelectedSegment] = useState<number | null>(null);
  const setHour = (hour: number) =>
    setInput((prev) => updateInput(ROUTE, ASSUMPTIONS, prev, { hour }));
  const pickedDir = picked
    ? (ROUTE.segments.find((s) => s.idx === [...activeSegments][0])?.dir ?? null)
    : null;

  // 지도에서 정류장을 누르면 '직접 고르기'로 바뀌고 시작·끝을 차례로 정한다
  const onStopClick = (seq: number) => {
    const next = pickStop(ROUTE, input.stopRange, seq);
    if (!next) return;
    setInput((prev) => updateInput(ROUTE, ASSUMPTIONS, prev, { stopRange: next }));
  };
  const when = `${input.dayType === 'weekday' ? '평일' : '휴일'} ${formatHour(input.hour)}`;
  const caption =
    'notice' in outcome
      ? `${when}, 해당 요일 1일 기준`
      : `${when}, 목표 배차 ${input.newHeadwayMin.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}분, 전환율 ${Math.round(input.shiftRatio * 100)}%, 해당 요일 1일 기준`;

  return (
    <div className="app">
      <header className="app-header">
        <h1>
          TrueGreen <span>· {route.meta.routeNo}번 배차 시뮬레이터</span>
        </h1>
        <p>배차를 늘리면 탄소가 얼마나 줄어들까?</p>
      </header>

      {/* 왼쪽: 시나리오 메뉴 (지오지브라의 대수 창처럼 변수를 고르고 조정) */}
      <aside className="app-sidebar" aria-label="시나리오 설정">
        <h2 className="panel-title">시나리오</h2>
        <ScenarioPanel route={ROUTE} assumptions={ASSUMPTIONS} value={input} onChange={setInput} />
      </aside>

      {/* 가운데: 지도 */}
      <main className="app-main">
        <MapView
          route={ROUTE}
          dayType={input.dayType}
          hour={input.hour}
          onHourChange={setHour}
          activeSegments={activeSegments}
          highlightSegments={picked ? activeSegments : undefined}
          selectedStops={input.stopRange}
          onStopClick={onStopClick}
          metric={metric}
          onMetricChange={setMetric}
          selectedSegment={selectedSegment}
          onSelectSegment={setSelectedSegment}
          onBlankClick={() => {
            if (
              !input.stopRange ||
              (input.stopRange.fromSeq === null && input.stopRange.toSeq === null)
            )
              return;
            setInput((prev) =>
              updateInput(ROUTE, ASSUMPTIONS, prev, { stopRange: { fromSeq: null, toSeq: null } }),
            );
          }}
        />
        <CongestionChart
          route={ROUTE}
          dayType={input.dayType}
          hour={input.hour}
          onHourChange={setHour}
          metric={metric}
          selectedSegment={selectedSegment}
          onSelectSegment={setSelectedSegment}
          highlightSegments={picked ? activeSegments : undefined}
          pickedDir={pickedDir}
        />
      </main>

      {/* 오른쪽: 결과 */}
      <aside className="app-results" aria-label="계산 결과">
        <h2 className="panel-title">결과</h2>
        <ResultCard title={`${areaLabel} 배차 변경 결과`} caption={caption} outcome={outcome} />
        <BreakEvenChart />
        <AssumptionPanel />
      </aside>
    </div>
  );
}
