// 정류장 사이 실제 도로 경로를 만들어 src/data/route-shape.json 에 저장한다.
//
// 실행: node scripts/build_route_shape.mjs
//
// OpenStreetMap에는 인천 701번 버스 노선(route relation)이 아직 등록되어 있지 않아
// (2026-12-15 Overpass로 확인), 정류장 좌표를 순서대로 이어 도로 길찾기(OSRM)로
// 구간별 경로를 만든다. 지도 화면은 이 파일만 읽으므로 실행할 때마다 외부 서버를
// 부르지 않는다. route.json(정류장·구간 데이터)은 읽기만 하고 수정하지 않는다.
//
// 결과 확인: 구간마다 길찾기 거리와 route.json의 구간 거리(distanceM)를 비교해
// 차이가 큰 구간을 출력한다. 차이가 크면 버스가 실제로 다니지 않는 길로 그려졌을 수
// 있으니 OVERRIDE_VIA에 경유 좌표를 넣어 다시 실행한다.

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROUTE_PATH = path.join(ROOT, 'src/data/route.json');
const OUT_PATH = path.join(ROOT, 'src/data/route-shape.json');

// OSRM 공개 데모 서버 (OpenStreetMap 도로 데이터, 자동차 프로필).
// 사용 정책: 가벼운 사용만 허용, 요청 사이 간격을 둔다.
// https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server
const OSRM = process.env.OSRM_URL || 'https://router.project-osrm.org';
const PROFILE = 'driving';

// 구간 idx → 경유 좌표 [lng, lat] 목록. 길찾기가 실제 버스 경로와 다를 때만 채운다.
const OVERRIDE_VIA = {};

// 길찾기를 쓰지 않고 정류장 사이를 직선으로 두는 구간 idx.
// 9: 가정(루원시티)역 회차(하행 → 상행). 자료상 378m인데 길찾기는 지하차도 차로로 잡혀
//    8.7km를 돌아가는 경로를 준다(route.json turnarounds 메모의 네이버 결과와 같은 문제).
const KEEP_STRAIGHT = new Set([9]);

// 거리 차이가 이 비율을 넘으면 경고한다.
const WARN_RATIO = 0.2;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n) => Math.round(n * 1e6) / 1e6;

async function routeLeg(points) {
  const coords = points.map(([lng, lat]) => `${lng},${lat}`).join(';');
  const url = `${OSRM}/route/v1/${PROFILE}/${coords}?overview=full&geometries=geojson&continue_straight=true`;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (body.code !== 'Ok') throw new Error(body.code);
      const [route] = body.routes;
      return { distanceM: route.distance, coordinates: route.geometry.coordinates };
    } catch (err) {
      if (attempt === 4) throw err;
      await sleep(1000 * 2 ** attempt);
    }
  }
}

const route = JSON.parse(await readFile(ROUTE_PATH, 'utf-8'));
const bySeq = new Map(route.stops.map((s) => [s.seq, s]));
const segments = [];

for (const seg of route.segments) {
  const from = bySeq.get(seg.fromSeq);
  const to = bySeq.get(seg.toSeq);
  if (KEEP_STRAIGHT.has(seg.idx)) {
    console.log(
      `${String(seg.idx).padStart(2)} ${from.name} → ${to.name}: 직선 유지 (KEEP_STRAIGHT)`,
    );
    segments.push({
      idx: seg.idx,
      fromSeq: seg.fromSeq,
      toSeq: seg.toSeq,
      routedDistanceM: null,
      line: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
    });
    continue;
  }

  const points = [[from.lng, from.lat], ...(OVERRIDE_VIA[seg.idx] ?? []), [to.lng, to.lat]];
  const leg = await routeLeg(points);

  // 길찾기 결과는 가장 가까운 도로 위 점에서 시작하므로, 정류장 좌표를 양 끝에 붙여
  // 구간 선이 정류장 표시와 이어지게 한다.
  const line = [
    [from.lat, from.lng],
    ...leg.coordinates.map(([lng, lat]) => [lat, lng]),
    [to.lat, to.lng],
  ].map(([lat, lng]) => [round(lat), round(lng)]);

  const diff = seg.distanceM ? (leg.distanceM - seg.distanceM) / seg.distanceM : 0;
  const flag = Math.abs(diff) > WARN_RATIO ? '  ⚠ 확인 필요' : '';
  console.log(
    `${String(seg.idx).padStart(2)} ${from.name} → ${to.name}: 길찾기 ${Math.round(leg.distanceM)}m / 자료 ${seg.distanceM}m (${(diff * 100).toFixed(0)}%)${flag}`,
  );

  segments.push({
    idx: seg.idx,
    fromSeq: seg.fromSeq,
    toSeq: seg.toSeq,
    routedDistanceM: Math.round(leg.distanceM),
    line,
  });
  await sleep(1100);
}

const out = {
  meta: {
    routeNo: route.meta.routeNo,
    method:
      'OpenStreetMap에 701번 노선 경로가 없어, 정류장 좌표를 순서대로 OSRM 자동차 길찾기로 이어 만든 경로',
    source: `OSRM (${OSRM}), 도로 데이터 © OpenStreetMap contributors (ODbL)`,
    generatedAt: new Date().toISOString().slice(0, 10),
    script: 'scripts/build_route_shape.mjs',
  },
  segments,
};

await writeFile(OUT_PATH, JSON.stringify(out) + '\n', 'utf-8');
console.log(`\n저장: ${path.relative(ROOT, OUT_PATH)} (${segments.length}개 구간)`);
