import route from './data/route.json';
import assumptions from './data/assumptions.json';
import { simulate } from './lib/simulate';
import type { Assumptions, SimulationRoute } from './lib/types';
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
    <main>
      <MapView />
      <CongestionChart />
      <ScenarioPanel />
      <ResultCard result={result} />
      <BreakEvenChart />
      <AssumptionPanel />
    </main>
  );
}
