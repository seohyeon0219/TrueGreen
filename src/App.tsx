import route from './data/route.json';
import assumptions from './data/assumptions.json';
import { useMemo, useState } from 'react';
import { simulate } from './lib/simulate';
import { formatHour } from './lib/congestion';
import {
  clampHeadway,
  currentHeadways,
  headwayRange,
  toScenario,
  type ScenarioInput,
} from './lib/scenario';
import type { Assumptions, Result, RouteData, SimulationRoute } from './lib/types';
import MapView from './components/MapView';
import CongestionChart from './components/CongestionChart';
import ScenarioPanel from './components/ScenarioPanel';
import ResultCard from './components/ResultCard';
import BreakEvenChart from './components/BreakEvenChart';
import AssumptionPanel from './components/AssumptionPanel';

const ROUTE = route as RouteData;
const ASSUMPTIONS = assumptions as Assumptions;

// 처음 화면: README 예시 화면과 같은 청라 중심부 평일 08시.
// 목표 배차 시작값은 assumptions.json 규칙대로 지금 배차(가장 긴 H0)로 둔다.
function initialInput(): ScenarioInput {
  const base = { dayType: 'weekday', hour: 8, scopeId: 'cheongna-core' } as const;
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

  const outcome = useMemo((): { result: Result } | { error: string } => {
    try {
      return { result: simulate(route as SimulationRoute, ASSUMPTIONS, toScenario(input)) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : '계산할 수 없는 조건이에요.' };
    }
  }, [input]);

  const scope = ROUTE.scopes.find((s) => s.id === input.scopeId);
  const activeSegments = useMemo(() => new Set(scope?.segmentIdx), [scope]);
  const caption = `${input.dayType === 'weekday' ? '평일' : '휴일'} ${formatHour(input.hour)}, 목표 배차 ${input.newHeadwayMin.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}분, 전환율 ${Math.round(input.shiftRatio * 100)}%, 해당 요일 1일 기준`;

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
          onHourChange={(hour) => setInput((prev) => ({ ...prev, hour }))}
          activeSegments={activeSegments}
        />
        <CongestionChart />
      </main>

      {/* 오른쪽: 결과 */}
      <aside className="app-results" aria-label="계산 결과">
        <h2 className="panel-title">결과</h2>
        <ResultCard
          title={`${scope?.label ?? ''} 배차 변경 결과`}
          caption={caption}
          outcome={outcome}
        />
        <BreakEvenChart />
        <AssumptionPanel />
      </aside>
    </div>
  );
}
