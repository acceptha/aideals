// src/app/api/health/route.ts
// GET /api/health — DB·캐시 상태 확인 (배포 후 점검, 장애 원인 구분용)
//
// 응답 포맷 예외: DB가 내려가면 503을 반환하지만 본문은 표준 에러 포맷
// ({ status, code, message })이 아니라 정상 응답과 같은 형태({ status, db, cache, timestamp })다.
// 모니터링 도구와 사람이 상태 코드와 무관하게 같은 필드를 읽어야 하고,
// "DB 장애"는 이 엔드포인트가 보고하는 정상적인 결과이지 처리 실패가 아니기 때문이다.
// (예상치 못한 예외는 다른 라우트와 같이 withErrorHandler가 500 표준 에러로 처리한다)
//
// 공개 응답에는 내부 정보(에러 메시지, 호스트, 버전)를 넣지 않는다. 원인은 서버 로그에만 남는다.

import { NextRequest, NextResponse } from "next/server";
import { withErrorHandler } from "@/lib/api/withErrorHandler";
import { hasValidCronSecret } from "@/lib/api/cronAuth";
import { getCacheStatus, type CacheStatus } from "@/lib/cache";
import {
  checkDatabase,
  getLatestMigrationName,
  type DatabaseStatus,
} from "@/lib/data/health";

type HealthStatus = "ok" | "degraded" | "down";

interface HealthResponse {
  /** ok: 정상, degraded: DB는 정상이나 캐시 서킷이 열림, down: DB 연결 불가 */
  status: HealthStatus;
  db: DatabaseStatus;
  cache: CacheStatus;
  timestamp: string;
  /** 마지막으로 적용된 Prisma 마이그레이션 이름. CRON_SECRET 인증 요청에만 포함된다 */
  migration?: string | null;
}

// 매 요청마다 실제 상태를 확인해야 하므로 정적 생성·캐시 대상에서 제외한다
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const resolveStatus = (db: DatabaseStatus, cache: CacheStatus): HealthStatus => {
  if (db === "down") return "down";
  // Redis 미설정(disabled)은 의도된 구성이므로 정상으로 본다
  return cache === "circuit_open" ? "degraded" : "ok";
};

export const GET = withErrorHandler(async (req: NextRequest) => {
  const db = await checkDatabase();
  const cache = getCacheStatus();

  const body: HealthResponse = {
    status: resolveStatus(db, cache),
    db,
    cache,
    timestamp: new Date().toISOString(),
  };

  // 운영자 전용 정보. DB가 내려가 있으면 조회하지 않는다
  if (hasValidCronSecret(req)) {
    body.migration = db === "ok" ? await getLatestMigrationName() : null;
  }

  return NextResponse.json(body, {
    status: db === "ok" ? 200 : 503,
    headers: NO_STORE_HEADERS,
  });
});
