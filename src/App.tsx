import route from './data/route.json';
import assumptions from './data/assumptions.json';
import { useEffect, useMemo, useState } from 'react';
import { simulate } from './lib/simulate';
import { ADDED_BUS_FUELS, FUEL_LABEL } from './lib/fuels';
import { breakEvenLine, type BreakEvenLine } from './lib/breakeven';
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
import PaneResizer from './components/PaneResizer';

const ROUTE = route as RouteData;
const ASSUMPTIONS = assumptions as Assumptions;

// 처음 화면: 노선 전체, 평일 08시.
// 목표 배차 시작값은 assumptions.json 규칙대로 지금 배차(가장 긴 H0)로 둔다.
function initialInput(): ScenarioInput {
  const base = { dayType: 'weekday', hour: 8, scopeId: 'all', stopRange: null } as const;
  const range = headwayRange(
    ASSUMPTIONS,
    currentHeadways(ROUTE, base.dayType, base.hour, base.scopeId),
  );
  return {
    ...base,
    newHeadwayMin: clampHeadway(range.max ?? range.min, range),
    shiftRatio: ASSUMPTIONS.shiftRatio.slider.default,
    addedBusFuel: 'cng',
  };
}

// 결과 창 너비 (px). styles.css의 --results-w 기본값과 같다
const RESULTS_W = 352;
const RESULTS_MIN = 300;
const RESULTS_KEY = 'truegreen.resultsWidth';
// 지도 칸이 너무 좁아지지 않게 결과 창은 화면의 절반까지만 넓힌다
const resultsMax = () => Math.max(RESULTS_MIN, Math.round(window.innerWidth * 0.5));

// 사생활 보호 모드처럼 저장소를 막은 브라우저에서는 localStorage가 예외를 던진다.
// 그때는 저장 없이 기본 너비로 동작한다
function savedResultsWidth() {
  let saved = NaN;
  try {
    saved = Number(localStorage.getItem(RESULTS_KEY));
  } catch {
    return RESULTS_W;
  }
  return Number.isFinite(saved) && saved >= RESULTS_MIN ? Math.min(saved, resultsMax()) : RESULTS_W;
}

export default function App() {
  const [input, setInput] = useState<ScenarioInput>(initialInput);
  const [resultsWidth, setResultsWidth] = useState(savedResultsWidth);
  const [maxWidth, setMaxWidth] = useState(resultsMax);
  useEffect(() => {
    try {
      localStorage.setItem(RESULTS_KEY, String(resultsWidth));
    } catch {
      // 저장하지 못해도 이번 화면에서는 끈 너비를 그대로 쓴다
    }
  }, [resultsWidth]);
  // 창을 줄이면 결과 창이 지도를 밀어내지 않게 상한을 다시 잰다
  useEffect(() => {
    const onResize = () => setMaxWidth(resultsMax());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const shownWidth = Math.min(resultsWidth, maxWidth);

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
    // 지금 배차는 각 방향 첫 구간의 운행횟수로 정한다(assumptions newHeadwayMin).
    // 그 구간이 이 시간에 운행하지 않으면 늘릴 기준이 없어 계산 결과가 대부분 비므로 이유를 알려 준다
    const headways = currentHeadways(
      ROUTE,
      input.dayType,
      input.hour,
      input.scopeId,
      input.stopRange,
    );
    const unknown = headways.filter((h) => h.headwayMin === null);
    if (unknown.length) {
      return {
        notice:
          unknown.length === headways.length
            ? '이 시간엔 운행 정보가 부족해 계산하지 않아요. 고른 구간에 운행 기록이 없어요.'
            : `이 시간엔 운행 정보가 부족해 계산하지 않아요. ${unknown
                .map((h) => (h.dir === 'up' ? '상행' : '하행'))
                .join('·')} 첫 구간에 운행 기록이 없어 지금 배차를 알 수 없어요.`,
      };
    }
    try {
      return { result: simulate(route as SimulationRoute, ASSUMPTIONS, toScenario(input)) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : '계산할 수 없는 조건이에요.' };
    }
  }, [input]);

  // 손익분기 차트: 고른 연료와 비교용 다른 연료의 전환율-순감축 직선
  const breakEvenLines = useMemo((): BreakEvenLine[] => {
    if (!('result' in outcome)) return [];
    const scenario = toScenario(input);
    return ADDED_BUS_FUELS.map((fuel) =>
      breakEvenLine(route as SimulationRoute, ASSUMPTIONS, scenario, fuel),
    ).filter((l): l is BreakEvenLine => l !== null);
  }, [input, outcome]);
  const breakEvenEmpty =
    'notice' in outcome
      ? outcome.notice
      : 'error' in outcome
        ? outcome.error
        : outcome.result.addedTrips === 0
          ? '목표 배차를 지금보다 줄이면 그려요.'
          : '배출량을 계산할 자료가 부족해 그리지 못했어요.';

  const scope = ROUTE.scopes.find((s) => s.id === input.scopeId);
  // 적용 구간. 직접 고르기에서 끝을 아직 안 골랐으면 흐리게 할 기준이 없으니 비워 둔다
  const activeSegments = useMemo(
    () =>
      input.stopRange && !completeRange(input.stopRange)
        ? undefined
        : new Set(selectedSegments(ROUTE, input.scopeId, input.stopRange).map((s) => s.idx)),
    [input.scopeId, input.stopRange],
  );
  const stopName = (seq: number) => ROUTE.stops.find((s) => s.seq === seq)?.name ?? '';
  const picked = completeRange(input.stopRange);
  const areaLabel = picked
    ? `${stopName(picked.fromSeq)} → ${stopName(picked.toSeq)}`
    : input.stopRange
      ? '직접 고른 구간'
      : (scope?.label ?? '');

  // 지도 색으로 쓸 값. 지도와 아래 혼잡도 차트가 함께 쓴다
  const [metric, setMetric] = useState<CongestionMetric>('onboard');
  const setHour = (hour: number) =>
    setInput((prev) => updateInput(ROUTE, ASSUMPTIONS, prev, { hour }));
  const pickedDir =
    picked && activeSegments
      ? (ROUTE.segments.find((s) => s.idx === [...activeSegments][0])?.dir ?? null)
      : null;
  const clearStops = () => {
    if (!input.stopRange || (input.stopRange.fromSeq === null && input.stopRange.toSeq === null))
      return;
    setInput((prev) =>
      updateInput(ROUTE, ASSUMPTIONS, prev, { stopRange: { fromSeq: null, toSeq: null } }),
    );
  };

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
      : `${when}, 목표 배차 ${input.newHeadwayMin.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}분, 전환율 ${Math.round(input.shiftRatio * 100)}%, ${input.addedBusFuel === 'cng' ? 'CNG 버스' : `${FUEL_LABEL[input.addedBusFuel]}버스`} 증차, 해당 요일 1일 기준`;

  return (
    <div className="app" style={{ '--results-w': `${shownWidth}px` } as React.CSSProperties}>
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
          onClearStops={clearStops}
        />
        <CongestionChart
          route={ROUTE}
          dayType={input.dayType}
          hour={input.hour}
          onHourChange={setHour}
          metric={metric}
          highlightSegments={picked ? activeSegments : undefined}
          pickedDir={pickedDir}
        />
      </main>

      <PaneResizer
        width={shownWidth}
        min={RESULTS_MIN}
        max={maxWidth}
        defaultWidth={RESULTS_W}
        onChange={setResultsWidth}
      />

      {/* 오른쪽: 결과 */}
      <aside className="app-results" aria-label="계산 결과">
        <h2 className="panel-title">결과</h2>
        <ResultCard
          title={`${areaLabel} 배차 변경 결과`}
          caption={caption}
          outcome={outcome}
          shiftRatio={input.shiftRatio}
          addedBusFuel={input.addedBusFuel}
        />
        <BreakEvenChart
          lines={breakEvenLines}
          fuel={input.addedBusFuel}
          shiftRatio={input.shiftRatio}
          typical={
            ASSUMPTIONS.shiftRatio.value
              ? [ASSUMPTIONS.shiftRatio.value[0], ASSUMPTIONS.shiftRatio.value[1]]
              : null
          }
          emptyText={breakEvenEmpty}
        />
        <AssumptionPanel
          assumptions={ASSUMPTIONS}
          route={ROUTE}
          dayType={input.dayType}
          hour={input.hour}
          addedBusFuel={input.addedBusFuel}
          shiftRatio={input.shiftRatio}
          headways={currentHeadways(
            ROUTE,
            input.dayType,
            input.hour,
            input.scopeId,
            input.stopRange,
          )}
        />
      </aside>
    </div>
  );
}
