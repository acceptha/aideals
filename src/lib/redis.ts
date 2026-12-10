// src/lib/redis.ts
// Upstash Redis 클라이언트 싱글턴.
// 환경변수가 없으면 null을 export하며, cache.ts에서 캐시를 스킵한다.
//
// 사용법:
//   import { redis } from "@/lib/redis";
//   if (redis) {
//     await redis.set("key", value, { ex: 3600 });
//     const cached = await redis.get<T>("key");
//   }

import { Redis } from "@upstash/redis";
import { env, isProduction } from "./env";

// undefined = 아직 초기화 안 됨, null = 환경변수 없어서 의도적 비활성화
const globalForRedis = globalThis as unknown as { redis: Redis | null | undefined };

/** Redis 요청 1건의 제한 시간 (ms). 재시도까지 포함한 전체 시간이다 */
const REDIS_REQUEST_TIMEOUT_MS = 1_000;

function createRedisClient(): Redis | null {
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
    return null;
  }
  return new Redis({
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
    // 기본값(5회 지수 백오프)은 Redis 장애 시 요청마다 수 초를 지연시킨다.
    // 캐시는 실패해도 DB로 폴백하므로 1회만 짧게 재시도한다.
    retry: { retries: 1, backoff: () => 50 },
    // 응답이 오지 않는 인스턴스(삭제된 DB 등)에 요청이 매달리지 않도록 제한 시간을 둔다.
    // 반드시 "함수" 형태로 넘긴다 (@upstash/redis 1.37 HttpClient.request 기준):
    //   - 함수: 요청마다 새 signal을 만들고, 중단되면 재시도 없이 에러를 throw한다 → cache.ts가 폴백
    //   - AbortSignal 값: 중단 시 에러 대신 { result: reason }을 정상 응답처럼 반환해
    //     캐시 히트로 오인되고, 한 번 만료된 signal이 이후 모든 요청을 즉시 중단시킨다
    signal: () => AbortSignal.timeout(REDIS_REQUEST_TIMEOUT_MS),
  });
}

export const redis: Redis | null =
  globalForRedis.redis !== undefined
    ? globalForRedis.redis
    : createRedisClient();

if (!isProduction) {
  globalForRedis.redis = redis;
}
