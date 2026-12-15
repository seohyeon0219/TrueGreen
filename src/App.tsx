import route from './data/route.json';
import assumptions from './data/assumptions.json';
import { simulate } from './lib/simulate';
import type { Assumptions, RouteData, SimulationRoute } from './lib/types';
import MapView from './components/MapView';
import CongestionChart from './components/CongestionChart';
import ScenarioPanel from './components/ScenarioPanel';
import ResultCard from './components/ResultCard';
import BreakEvenChart from './components/BreakEvenChart';
import AssumptionPanel from './components/AssumptionPanel';

export default function App() {
  // 입력 화면이 연결되기 전에는 검산에 사용한 조건을 명시한다.
  const result = simulate(route as SimulationRoute, assumptions as Assumptions, {
    dayType: 'weekday',
    hours: [8],
    scopeId: 'cheongna-core',
    newHeadwayMin: 10,
    overrides: {},
  });

  return (
    <div className="app">
      <header className="app-header">
        <div className="route-plate" aria-hidden>
          {route.meta.routeNo}
        </div>
        <div className="app-heading">
          <h1>{route.meta.routeNo}번 배차 시뮬레이터</h1>
          <p>배차를 늘리면 탄소가 얼마나 줄어들까?</p>
        </div>
        <span className="app-brand">TrueGreen</span>
      </header>

      {/* 왼쪽: 시나리오 메뉴 (지오지브라의 대수 창처럼 변수를 고르고 조정) */}
      <aside className="app-sidebar" aria-label="시나리오 설정">
        <h2 className="panel-title">시나리오</h2>
        <ScenarioPanel />
      </aside>

      {/* 가운데: 지도 */}
      <main className="app-main">
        <MapView route={route as RouteData} />
        <CongestionChart />
      </main>

      {/* 오른쪽: 결과 */}
      <aside className="app-results" aria-label="계산 결과">
        <h2 className="panel-title">결과</h2>
        <ResultCard result={result} />
        <BreakEvenChart />
        <AssumptionPanel />
      </aside>
    </div>
  );
}
