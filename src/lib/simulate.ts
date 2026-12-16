import type {
  Assumptions,
  EmissionFactor,
  Result,
  Scenario,
  Segment,
  SimulationRoute,
} from './types';
import { addedBusFactor } from './fuels';

type Value = number | null;
type Connector = { distanceM: number; speedKmh?: number };
type Leg = { segments: Segment[]; inService: boolean };

// 결측값을 합계에서 빠뜨리면 같은 시나리오의 수요와 탄소가 다른 범위를 가리킨다.
function sum(values: Value[]): Value {
  let total = 0;
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) return null;
    total += value;
  }
  return total;
}

function product(a: Value, b: Value): Value {
  if (a === 0 || b === 0) return 0;
  return a === null || b === null ? null : a * b;
}

function valid(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function factorAt(factor: EmissionFactor | null, speed?: Value): Value {
  if (factor?.form === 'constant') return valid(factor.gPerKm) ? factor.gPerKm : null;
  if (!speed || !valid(speed)) return null;
  if (factor?.form === 'table') {
    const matches = factor.table?.filter((b) => speed >= b.minKmh && speed < b.maxKmh);
    const rate = matches?.length === 1 ? matches[0].gPerKm : null;
    return valid(rate) ? rate : null;
  }
  const f = factor?.formula;
  if (
    factor?.form === 'formula' &&
    f?.expression === 'a*V^b' &&
    speed >= f.minKmh &&
    (f.exclusiveMax ? speed < f.maxKmh : speed <= f.maxKmh)
  ) {
    const rate = f.coefficients.a * speed ** f.coefficients.b;
    return valid(rate) ? rate : null;
  }
  return null;
}

function between(route: SimulationRoute, from: number, to: number): Segment[] {
  const segments = route.segments
    .filter((s) => s.fromSeq >= from && s.toSeq <= to)
    .sort((a, b) => a.fromSeq - b.fromSeq);
  if (
    !segments.length ||
    segments[0].fromSeq !== from ||
    segments[segments.length - 1].toSeq !== to ||
    segments.some(
      (s, i) => i > 0 && (segments[i - 1].toSeq !== s.fromSeq || s.dir !== segments[0].dir),
    )
  ) {
    throw new RangeError('같은 방향의 연속된 출발·도착 정류장을 선택하세요.');
  }
  return segments;
}

function selectLegs(
  route: SimulationRoute,
  scenario: Scenario,
): { legs: Leg[]; connectors: Connector[] | null } {
  const scope = route.scopes.find((s) => s.id === scenario.scopeId);
  if (!scenario.stopRange && !scope) throw new RangeError('등록된 운행 구간을 선택하세요.');
  const selected = scenario.stopRange
    ? between(route, scenario.stopRange.fromSeq, scenario.stopRange.toSeq)
    : route.segments.filter((s) => scope!.segmentIdx.includes(s.idx));
  const legs = ['up', 'down']
    .map((dir) => ({
      segments: selected
        .filter((s) => (s.dir ?? 'up') === dir)
        .sort((a, b) => a.fromSeq - b.fromSeq),
      inService: true,
    }))
    .filter((leg) => leg.segments.length);
  if (!legs.length) throw new RangeError('선택한 구간이 비어 있습니다.');
  for (const leg of legs) {
    if (leg.segments.some((s, i) => i > 0 && leg.segments[i - 1].toSeq !== s.fromSeq))
      throw new RangeError('각 방향에서 연속된 구간을 선택하세요.');
  }
  if (!scenario.stopRange && scope?.id === 'all') return { legs, connectors: [] };

  const outbound = legs[0].segments;
  const up = outbound[0].dir !== 'down';
  const seq = up ? 'upStopSeq' : 'downStopSeq';
  const other = up ? 'downStopSeq' : 'upStopSeq';
  const start = route.turnarounds?.find((t) => t[seq] === outbound[0].fromSeq);
  const end = route.turnarounds?.find((t) => t[seq] === outbound[outbound.length - 1].toSeq);
  if (!start || !end) return { legs, connectors: null };
  if (legs.length === 1)
    legs.push({ segments: between(route, end[other], start[other]), inService: false });
  const reverse = legs[1].segments;
  if (reverse[0].fromSeq !== end[other] || reverse[reverse.length - 1].toSeq !== start[other])
    throw new RangeError('두 방향의 시작·도착 정류장 쌍을 확인하세요.');
  return {
    legs,
    connectors: [
      {
        distanceM: up ? end.upToDownM : end.downToUpM,
        speedKmh: up ? end.upToDownSpeedKmh : end.downToUpSpeedKmh,
      },
      {
        distanceM: up ? start.downToUpM : start.upToDownM,
        speedKmh: up ? start.downToUpSpeedKmh : start.upToDownSpeedKmh,
      },
    ],
  };
}

// 목표 배차까지 필요한 추가 영업 편수 (회/시간). 이미 목표보다 자주 오면 0
function extraTrips(trips: Value, target: number): Value {
  if (!valid(trips) || trips === 0) return null;
  return 60 / trips <= target ? 0 : 60 / target - trips;
}

// 한 방향에 영업편을 added회 더했을 때의 승차 증가 (중간점 탄력성)
function ridersGained(
  trips: Value,
  added: Value,
  boardings: Value,
  a: Assumptions,
  override?: number,
): Value {
  if (!valid(trips) || trips === 0 || added === null) return null;
  if (added === 0) return 0;
  const h0 = 60 / trips;
  const h1 = 60 / (trips + added);
  const band = a.headwayElasticity.value?.find(
    (b) =>
      (b.minHeadwayMin === null || h0 >= b.minHeadwayMin) &&
      (b.maxHeadwayMin === null ||
        h0 < b.maxHeadwayMin ||
        (b.inclusiveMax && h0 === b.maxHeadwayMin)),
  );
  const elasticity = override ?? band?.value;
  if (elasticity === undefined || a.elasticityMethod.value !== 'midpoint') return null;
  const k = (elasticity * (h1 - h0)) / (h1 + h0);
  return Math.abs(k) < 1 ? product(boardings, (2 * k) / (1 - k)) : null;
}

export function simulate(route: SimulationRoute, a: Assumptions, scenario: Scenario): Result {
  const { legs, connectors } = selectLegs(route, scenario);
  const shift = scenario.overrides.shiftRatio ?? a.shiftRatio.slider.default;
  const distance =
    scenario.overrides.carTripM ?? a.carTripM.value ?? route.avgTripM[scenario.dayType];
  const floor = a.newHeadwayMin.value?.floorMin;
  const elasticity = scenario.overrides.elasticity;
  if (
    !valid(scenario.newHeadwayMin) ||
    scenario.newHeadwayMin <= 0 ||
    !valid(floor) ||
    floor <= 0 ||
    !valid(shift) ||
    shift < a.shiftRatio.slider.min ||
    shift > a.shiftRatio.slider.max ||
    (distance !== null && !valid(distance)) ||
    (elasticity !== undefined &&
      (!Number.isFinite(elasticity) ||
        elasticity < a.headwayElasticity.slider.min ||
        elasticity > a.headwayElasticity.slider.max))
  )
    throw new RangeError('배차·전환율·탄력성·대체거리 입력 범위를 확인하세요.');
  const target = Math.max(floor, scenario.newHeadwayMin);
  const bus =
    route.vehicleFuel && route.vehicleFuel === a.busEmissionFactor.value?.fuel
      ? a.busEmissionFactor.value
      : null;
  // 기존 운행은 노선 대표 연료(CNG), 늘리는 버스만 시나리오에서 고른 연료를 쓴다
  const addedFactor = addedBusFactor(a, scenario.addedBusFuel ?? 'cng')?.value;
  const addedBus =
    (scenario.addedBusFuel ?? 'cng') === 'cng'
      ? bus
      : addedFactor?.fuel === scenario.addedBusFuel
        ? addedFactor
        : null;
  const hours = [...new Set(scenario.hours)];
  if (!hours.length || hours.some((h) => !Number.isInteger(h) || h < 0 || h > 23))
    throw new RangeError('0~23시 중 적용 시간을 선택하세요.');

  const hourly = hours.map((hour) => {
    const matches = (row: { dayType: string; hour: number }) =>
      row.dayType === scenario.dayType && row.hour === hour;
    const segments = new Map(route.hourlySegments.filter(matches).map((r) => [r.segmentIdx, r]));
    const stops = new Map(
      route.hourlyBoardings.filter(matches).map((r) => [r.stopSeq, r.boardings]),
    );
    const service = legs
      .filter((leg) => leg.inService)
      .map((leg) => {
        const trips = segments.get(leg.segments[0].idx)?.trips ?? null;
        return {
          trips,
          boardings: sum(leg.segments.map((s) => stops.get(s.fromSeq) ?? null)),
          extra: extraTrips(trips, target),
        };
      });
    const extras = service.map((s) => s.extra);
    const cycles = extras.every((n): n is number => n !== null) ? Math.max(...extras) : null;
    // 같은 차량이 순환마다 두 방향을 모두 영업하므로, 덜 모자란 방향도 cycles만큼 더 자주 온다.
    // 그 방향의 승차도 목표 배차가 아니라 실제로 늘어난 편수로 계산한다
    const riderRows = service.map((s) => ridersGained(s.trips, cycles, s.boardings, a, elasticity));
    const driven = legs.flatMap((leg) =>
      leg.segments.map((s) => ({
        distanceM: s.distanceM,
        speedKmh: segments.get(s.idx)?.speedKmh,
      })),
    );
    const pieces = connectors && [...driven, ...connectors];
    const kgPer = (factor: EmissionFactor | null) => (m: number, speed?: Value) =>
      valid(m) ? product(m / 1_000_000, factorAt(factor, speed)) : null;
    const kgPerPass = kgPer(bus);
    const addedKgPerPass = kgPer(addedBus);
    // 한쪽 영업편만 늘어나도 같은 차량이 두 방향을 모두 주행한다.
    const km = pieces && sum(pieces.map((s) => (valid(s.distanceM) ? s.distanceM / 1000 : null)));
    const busKg = pieces && sum(pieces.map((s) => addedKgPerPass(s.distanceM, s.speedKmh)));
    const current = sum(
      legs
        .filter((l) => l.inService)
        .flatMap((l) =>
          l.segments.map((s) => {
            const row = segments.get(s.idx);
            return product(row?.trips ?? null, kgPerPass(s.distanceM, row?.speedKmh));
          }),
        ),
    );
    const riders = sum(riderRows);
    const periods = a.carSpeedHours.value;
    const period =
      periods &&
      (Object.keys(periods) as (keyof typeof periods)[]).filter((p) => periods[p]?.includes(hour));
    const speed = period?.length === 1 ? a.carSpeedKmh.value?.[period[0]] : null;
    const carRate = factorAt(a.carEmissionFactor.value, speed);
    const carAt100 = product(product(riders, distance), carRate);
    return {
      trips: product(cycles, service.length),
      km: product(cycles, km),
      kg: product(cycles, busKg),
      current,
      riders,
      boardings: sum(service.map((s) => s.boardings)),
      carAt100: carAt100 === null ? null : carAt100 / 1_000_000,
    };
  });
  const total = (key: keyof (typeof hourly)[number]) => sum(hourly.map((h) => h[key]));
  const addedBusKg = total('kg'),
    currentBusKg = total('current'),
    addedRiders = total('riders');
  const boardings = total('boardings'),
    carAt100 = total('carAt100');
  const avoidedCarKg = product(shift, carAt100);
  const netKg = sum([addedBusKg, product(-1, avoidedCarKg)]);
  // 새 승객이 0명이면 나눌 수 없어 비율은 null이다. 늘린 버스가 있으면 breakEvenOver100으로
  // "어떤 전환율로도 못 메움"을 알린다.
  const breakEvenRatio = carAt100 && addedBusKg !== null ? addedBusKg / carAt100 : null;
  return {
    addedTrips: total('trips'),
    addedBusKm: total('km'),
    addedBusKg,
    addedRiders,
    currentBusKg,
    ridershipChangeRate: boardings && addedRiders !== null ? addedRiders / boardings : null,
    carTripsAvoided: product(addedRiders, shift),
    avoidedCarKg,
    netKg,
    reducedKg: product(-1, netKg),
    baselineKg: sum([currentBusKg, avoidedCarKg]),
    afterKg: sum([currentBusKg, addedBusKg]),
    breakEvenRatio,
    breakEvenOver100:
      breakEvenRatio !== null
        ? breakEvenRatio > 1
        : carAt100 === 0 && addedBusKg !== null && addedBusKg > 0
          ? true
          : null,
  };
}
