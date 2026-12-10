// src/lib/data/health.ts — 헬스 체크용 DB 확인
//
// 캐시를 거치지 않는다 (withCache를 쓰면 DB가 내려가도 캐시 히트로 "ok"가 나온다).
// 두 함수 모두 throw하지 않는다. 실패 원인은 서버 로그에만 남기고 호출 측에는 결과만 돌려준다.

import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export type DatabaseStatus = "ok" | "down";

interface MigrationRow {
  migration_name: string;
}

/** 헬스 체크 쿼리 1건의 제한 시간 (ms). 응답 없는 DB에 함수가 매달리지 않게 한다 */
export const HEALTH_DB_TIMEOUT_MS = 3_000;

/**
 * 제한 시간 안에 끝나지 않으면 reject한다.
 * 쿼리 자체를 취소하지는 못하므로(Prisma에 취소 API가 없다) 응답만 먼저 돌려보낸다.
 */
const withTimeout = async <T>(query: Promise<T>, timeoutMs: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`DB 응답 시간 초과 (${timeoutMs}ms)`)),
      timeoutMs,
    );
  });

  try {
    return await Promise.race([query, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

/** DB에 `SELECT 1`을 보내 연결 가능 여부를 확인한다 */
export const checkDatabase = async (
  timeoutMs: number = HEALTH_DB_TIMEOUT_MS,
): Promise<DatabaseStatus> => {
  try {
    await withTimeout(prisma.$queryRaw`SELECT 1`, timeoutMs);
    return "ok";
  } catch (err) {
    logger.error("헬스 체크: DB 확인 실패", {
      context: "health",
      data: { error: err instanceof Error ? err.message : String(err) },
    });
    return "down";
  }
};

/**
 * 운영 DB에 마지막으로 적용이 끝난 Prisma 마이그레이션 이름.
 * 배포 후 `prisma/migrations`의 최신 폴더명과 비교해 누락 여부를 확인하는 용도다.
 * 조회에 실패하면 null을 반환한다 (헬스 응답을 에러로 만들지 않는다).
 */
export const getLatestMigrationName = async (
  timeoutMs: number = HEALTH_DB_TIMEOUT_MS,
): Promise<string | null> => {
  try {
    const rows = await withTimeout(
      prisma.$queryRaw<MigrationRow[]>`
        SELECT migration_name
        FROM _prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
        ORDER BY finished_at DESC, migration_name DESC
        LIMIT 1
      `,
      timeoutMs,
    );
    return rows[0]?.migration_name ?? null;
  } catch (err) {
    logger.warn("헬스 체크: 마이그레이션 이름 조회 실패", {
      context: "health",
      data: { error: err instanceof Error ? err.message : String(err) },
    });
    return null;
  }
};
