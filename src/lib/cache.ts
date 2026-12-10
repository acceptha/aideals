// src/lib/cache.ts
// Redis 캐시 유틸리티.
// API Route에서 withCache()로 감싸면 자동으로 캐시 히트/미스를 처리한다.
//
// 사용법:
//   const data = await withCache("categories:all", 86400, async () => {
//     return prisma.category.findMany({ ... });
//   });

import { redis } from "./redis";
import { logger } from "./logger";

/** TTL 프리셋 (초 단위) */
export const CACHE_TTL = {
  CATEGORY: 86400,    // 24시간 — 거의 변하지 않음
  STYLE_DETAIL: 600,  // 10분
  PRODUCT_DETAIL: 600,// 10분
  LIST: 300,          // 5분 — 목록/검색
  PRICE: 180,         // 3분 — 가격 데이터 (가장 자주 변함)
} as const;

/** Redis 장애 감지 후 캐시를 건너뛰는 시간 (ms) */
const CIRCUIT_OPEN_MS = 30_000;

// ── 서킷 브레이커 ──
// Redis 호출이 실패하면 일정 시간 동안 Redis를 건너뛰고 DB로 바로 간다.
// 장애 중 매 요청이 Redis 타임아웃을 기다리며 느려지는 것을 막는다.
let circuitOpenUntil = 0;

const isCircuitOpen = (): boolean => Date.now() < circuitOpenUntil;

const openCircuit = (context: string, data: Record<string, unknown>): void => {
  const wasOpen = isCircuitOpen();
  circuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
  if (!wasOpen) {
    logger.warn(`${context} — ${CIRCUIT_OPEN_MS / 1000}초간 캐시 비활성화`, {
      context: "cache",
      data,
    });
  }
};

/** 테스트 전용: 서킷 상태 초기화 */
export const resetCacheCircuit = (): void => {
  circuitOpenUntil = 0;
};

/** 캐시 상태. disabled: Redis 미설정, circuit_open: 장애 감지로 건너뛰는 중 */
export type CacheStatus = "disabled" | "ok" | "circuit_open";

/**
 * 현재 캐시 상태 (헬스 체크용). 메모리의 서킷 상태만 읽고 Redis를 호출하지 않는다.
 * 서킷은 인스턴스별 상태이므로 "ok"는 "이 인스턴스가 최근 30초간 실패를 보지 못했다"는 뜻이다.
 */
export const getCacheStatus = (): CacheStatus => {
  if (!redis) return "disabled";
  return isCircuitOpen() ? "circuit_open" : "ok";
};

/**
 * JSON 직렬화를 거친 뒤의 타입. Date는 ISO 문자열이 된다.
 * 캐시 히트(역직렬화된 값)와 미스(DB 값)의 형태가 달라지지 않도록
 * withCache는 항상 이 형태로 반환한다.
 */
export type Serialized<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Serialized<U>[]
    : T extends object
      ? { [K in keyof T]: Serialized<T[K]> }
      : T;

const serialize = <T>(data: T): Serialized<T> =>
  (data === undefined ? data : JSON.parse(JSON.stringify(data))) as Serialized<T>;

/**
 * Redis 캐시 래퍼.
 * 캐시에 데이터가 있으면 반환, 없으면 fetcher 실행 후 캐시에 저장.
 *
 * 반환값은 캐시 여부와 무관하게 JSON 직렬화된 형태(Serialized<T>)다.
 * Date 필드는 ISO 문자열이므로 소비 측에서 필요할 때 new Date()로 변환한다.
 */
export const withCache = async <T>(
  key: string,
  ttl: number,
  fetcher: () => Promise<T>,
): Promise<Serialized<T>> => {
  if (!redis || isCircuitOpen()) return serialize(await fetcher());

  try {
    const cached = await redis.get<Serialized<T>>(key);
    if (cached !== null && cached !== undefined) {
      logger.debug("캐시 히트", { context: "cache", data: { key } });
      return cached;
    }
  } catch (err) {
    // Redis 장애 시 DB로 폴백
    openCircuit("캐시 조회 실패, DB 폴백", { key, error: (err as Error).message });
    return serialize(await fetcher());
  }

  const data = serialize(await fetcher());

  try {
    await redis.set(key, data, { ex: ttl });
  } catch (err) {
    openCircuit("캐시 저장 실패", { key, error: (err as Error).message });
  }

  return data;
};

/**
 * 캐시 무효화. 절대 throw하지 않는다.
 *
 * - `*`가 없는 패턴은 키 하나이므로 SCAN 없이 바로 DEL한다.
 * - `*`가 있으면 SCAN으로 일치하는 키를 찾아 지운다.
 * - 서킷이 열려 있으면 건너뛴다. Redis 장애 중 쓰기 경로(관리자 CUD, 크롤러)가 매번
 *   실패하는 호출과 경고 로그를 반복하지 않게 한다. 실패하면 서킷을 열고, 로그는
 *   withCache와 같이 서킷 구간당 한 번만 남는다.
 *   (장애가 30초 안에 복구되면 그 사이 건너뛴 키는 TTL 동안 stale로 남을 수 있다)
 */
export const invalidateCache = async (pattern: string): Promise<void> => {
  if (!redis || isCircuitOpen()) return;
  const client = redis;

  try {
    if (!pattern.includes("*")) {
      await client.del(pattern);
      return;
    }

    let cursor = "0";
    do {
      const result = await client.scan(cursor, { match: pattern, count: 100 });
      cursor = String(result[0]);
      const keys = result[1] as string[];
      if (keys.length > 0) {
        await client.del(...keys);
      }
    } while (cursor !== "0");
  } catch (err) {
    openCircuit("캐시 무효화 실패", {
      pattern,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

/**
 * 캐시 키에 넣을 값을 인코딩한다.
 * 구분자(`&`, `=`, `:`, `,`)가 값 안에 그대로 들어가면 서로 다른 파라미터 조합이
 * 같은 키가 되므로(예: color="red&gender=male") encodeURIComponent로 이스케이프한다.
 * 배열은 원소별로 인코딩한 뒤 `,`로 잇는다.
 */
const encodeKeyValue = (value: unknown): string =>
  Array.isArray(value)
    ? value.map((item) => encodeURIComponent(String(item))).join(",")
    : encodeURIComponent(String(value));

/**
 * 쿼리 파라미터를 캐시 키로 변환한다: `<prefix>:<k1>=<v1>&<k2>=<v2>` (키 이름순).
 * prefix는 그대로 두므로 `styles:list*` 같은 prefix 패턴 무효화와 호환된다.
 */
export const buildCacheKey = (prefix: string, params: Record<string, unknown>): string => {
  const sorted = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${encodeKeyValue(v)}`)
    .join("&");
  return sorted ? `${prefix}:${sorted}` : prefix;
};
