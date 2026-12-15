// src/lib/types.ts
// 배차 추가 시뮬레이터 데이터 설계 (초안)
// - route.json, assumptions.json 의 모양과 simulate() 입출력을 정의한다.
// - "TBD" 주석 = 팀 확인 전. 확정되면 주석을 지운다.
//
// 단위 규칙 (파일 전체 공통)
//   거리: m (원본 구간거리가 m)       시간: 초(sec)        배차간격: 분(min)
//   승차·재차: 통행(건) — 사람 수가 아니라 승차 횟수
//   운행: 회                          탄소: kgCO2
//   시간대: hour 0–23, 1시간 단위 (회의 결정)

/* ───────────────────────── route.json ───────────────────────── */

export type DayType = "weekday" | "holiday"; // 평일 / 공휴일(휴일)

export type RouteData = {
  meta: {
    routeNo: string;            // "701"
    operator: string;           // "인천교통공사"
    isDummy: boolean;           // 더미값이면 true (API 데이터 받기 전)
    sources: {
      stops: string;            // 정류장·구간거리 출처 + 기준일
      coords: string;           // 좌표 출처 + 기준일
      headway: string;          // 배차간격 출처 + 기준일
      vehicleFuel?: string;      // 대표 연료의 출처와 적용 범위
      hourly: string;           // 재차·운행횟수·승차 출처
    };
    // TBD(현승): 평일/휴일 대표값을 어떤 날짜로 만들지 (예: 평일 5일 평균)
    sampleDates: Record<DayType, string[]>;
  };

  // 현재 배차간격 (분). 출처: 인천시 시내버스 노선현황
  // TBD(현승): 노선현황에 휴일 배차가 따로 있는지 미확인 → 없으면 holiday = null
  headwayMin: Record<DayType, number | null>;

  // 시나리오 대표 연료. 버스 배출계수와 일치할 때만 사용한다.
  vehicleFuel: "diesel" | "cng" | "electric" | "hydrogen" | null;

  stops: Stop[];
  segments: Segment[];

  // 메뉴에서 고를 적용 구간 목록. "노선 전체"는 항상 포함
  scopes: Scope[];

  hourlySegments: HourlySegment[];
  hourlyBoardings: HourlyBoarding[];

  // [실측값] 승객 평균 승차거리 (m), 현승 계산
  // = Σ(구간 재차승객수 × 구간거리) ÷ Σ(승차 건수), 같은 dayType의 하루 전체 기준
  // assumptions.json의 carTripM(대체되는 승용차 주행거리) 기본값으로 사용
  avgTripM: Record<DayType, number | null>;

  // [실측값] 정류장별 회차 거리 (m), 현승 측정 — 카카오맵 자동차 길찾기
  // 구간만 추가 운행할 때 구간 끝 정류장에서 반대 방향 정류장까지 돌아가는 거리
  turnarounds: Turnaround[];
};

export type Turnaround = {
  stopName: string;
  upStopSeq: number;            // 상행 정류장 seq (stops와 연결)
  downStopSeq: number;          // 하행 정류장 seq
  upToDownM: number;            // 상행 정류장 → 유턴 → 하행 정류장
  downToUpM: number;            // 하행 정류장 → 유턴 → 상행 정류장
};

export type Stop = {
  seq: number;                  // 노선 내 순서 (1부터)
  stopId: string;               // 정류소아이디 (노선↔좌표 연결 키)
  stopNo: string;               // 정류소번호 (노선↔승객 CSV 연결 키)
  name: string;
  lat: number;                  // 주의: 원본 CSV는 위도·경도 열 이름이 바뀌어 있음
  lng: number;
  // 9/30 하루 승하차 건수, 모든 노선 합계 → 지도 참고용. 계산에 쓰지 않음
  dailyOnOffAllRoutes: number | null;
};

export type Segment = {
  idx: number;                  // 0부터
  fromSeq: number;
  toSeq: number;
  dir?: "up" | "down";          // 초기 예시 데이터에는 방향이 생략되어 있다
  distanceM: number;            // 구간거리 (m)
};

export type Scope = {
  id: string;                   // "all", "cheongna-core"
  label: string;                // 메뉴에 보일 이름
  segmentIdx: number[];         // 포함 구간
  // 기존 구간 합계 필드. 부분 구간은 정류장 쌍별 turnarounds를 사용한다.
  turnaroundM: number | null;
};

export type HourlySegment = {
  dayType: DayType;
  hour: number;                 // 0–23
  segmentIdx: number;
  onboard: number | null;              // 구간 재차승객수 (통행)
  trips: number;                // 운행횟수 (회)
  // trips는 해당 방향의 구간 통과 횟수다.
  // 구간 운행시간 (초). API 단위 미확인(현승 확인) → 전처리에서 초로 변환
  runTimeSec: number | null;

  // [실측값] 현승 계산
  avgLoad: number | null;       // 버스 1대당 평균 탑승 인원 = onboard ÷ trips (통행/회)
  speedKmh: number | null;      // 구간 운행 속도 = (distanceM ÷ 1000) ÷ (runTimeSec ÷ 3600)
};

export type HourlyBoarding = {
  dayType: DayType;
  hour: number;
  stopSeq: number;
  boardings: number;            // 승차 건수 (통행), 701번만
};

/* ─────────────────────── assumptions.json ────────────────────── */

export type AssumptionStatus = "실측" | "원문 확인" | "가정" | "미확인";

export type Assumption<T = unknown> = {
  key: string;
  label: string;
  value: T | null;              // 아직 값이 없으면 null
  unit: string;
  adjustable: boolean;          // 메뉴에서 바꿀 수 있는지
  source: string;
  status: AssumptionStatus;
  note?: string;                // 적용 조건, 한계
};

// 탄력성은 현재 배차간격 구간별로 값이 다름
export type ElasticityBand = {
  minHeadwayMin: number | null; // 이상 (null = 하한 없음)
  maxHeadwayMin: number | null; // 미만 또는 이하 (inclusiveMax 참고)
  inclusiveMax: boolean;
  value: number;
};

type CarPeriods<T> = Record<"amPeak" | "offPeak" | "pmPeak", T> & { other?: T };

export type Assumptions = {
  shiftRatio: Assumption<number[]> & { slider: { min: number; max: number; default: number } };               // [0.33, 0.5]
  headwayElasticity: Assumption<ElasticityBand[]> & { slider: { min: number; max: number } };
  elasticityMethod: Assumption<"approx" | "midpoint">; // 1차 구현은 중간점 방식
  carOccupancy: Assumption<number>;               // 인/대
  carTripM: Assumption<number>;                   // 대체되는 승용차 주행거리 (m)
  carSpeedKmh: Assumption<CarPeriods<number>>;
  carSpeedHours: Assumption<CarPeriods<number[]>>;
  busEmissionFactor: Assumption<EmissionFactor>;
  carEmissionFactor: Assumption<EmissionFactor>;
  newHeadwayMin: Assumption<{ floorMin: number }>;
};

// 차속과 무관한 상수 또는 속도 구간별 표·산출식
export type EmissionFactor = {
  form: "constant" | "table" | "formula" | null;
  gPerKm?: number;  // 검증된 정속 독립 계수가 있는 경우
  fuel?: NonNullable<RouteData["vehicleFuel"]>;  // 버스 계수는 노선 연료와 일치해야 한다
  table?: { minKmh: number; maxKmh: number; gPerKm: number }[];
  formula?: { expression: "a*V^b"; coefficients: { a: number; b: number }; minKmh: number; maxKmh: number; exclusiveMax?: boolean };
};

/* ─────────────────────── simulate() 입출력 ───────────────────── */

export type Scenario = {
  dayType: DayType;
  hours: number[];              // 적용 시간대 (0–23)
  scopeId: string;              // Scope.id
  newHeadwayMin: number;        // 변경 배차간격 (분)
  // 메뉴에서 바꾼 가정값. 없으면 assumptions.json 기본값
  overrides: {
    shiftRatio?: number;
    elasticity?: number;
    carTripM?: number;
  };
  // 같은 방향의 연속 구간. 지정하면 해당 편만 영업하고 반대편은 공차로 복귀한다.
  stopRange?: { fromSeq: number; toSeq: number };
};

// #7이 합쳐지기 전 노선 파일에는 양 끝 회차 자료가 없다.
export type SimulationRoute = Omit<RouteData, "turnarounds"> & {
  turnarounds?: {
    upStopSeq: number;
    downStopSeq: number;
    upToDownM: number;
    downToUpM: number;
    upToDownSpeedKmh?: number;
    downToUpSpeedKmh?: number;
  }[];
};

// 선택 요일의 1일 기준. 필요한 관측값이나 가정이 누락된 결과는 null이다.
export type Result = {
  addedTrips: number | null;          // 추가 영업 편도 횟수
  addedBusKm: number | null;          // 공차와 회차 포함
  addedBusKg: number | null;
  ridershipChangeRate: number | null;
  addedRiders: number | null;
  carTripsAvoided: number | null;
  avoidedCarKg: number | null;
  netKg: number | null;               // 추가 버스 − 회피 승용차
  currentBusKg: number | null;
  baselineKg: number | null;
  afterKg: number | null;
  reducedKg: number | null;           // 회피 승용차 − 추가 버스
  breakEvenRatio: number | null;
  breakEvenOver100: boolean | null;
};
