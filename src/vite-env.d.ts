/// <reference types="vite/client" />

interface ImportMetaEnv {
  // 지도 배경 타일 주소. 비워 두면 OpenStreetMap 기본 타일을 쓴다.
  readonly VITE_TILE_URL?: string;
  readonly VITE_TILE_ATTRIBUTION?: string;
}
