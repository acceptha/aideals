// src/app/api/cron/crawl/route.ts
// GET /api/cron/crawl — Vercel Cron이 호출하는 가격 크롤링 엔드포인트
//
// Vercel Cron은 vercel.json의 crons 설정에 따라 이 엔드포인트를 주기적으로 호출한다.
// Authorization 헤더의 Bearer 토큰으로 CRON_SECRET을 검증하여 외부 호출을 차단한다.
// 한 번에 전체를 돌지 않고, 오래전에 시도한 링크부터 배치로 처리한다 (함수 실행 시간 제한 대응).

import { NextRequest, NextResponse } from "next/server";
import { withErrorHandler } from "@/lib/api/withErrorHandler";
import { AppError } from "@/lib/api/errors";
import { hasValidCronSecret } from "@/lib/api/cronAuth";
import { logger } from "@/lib/logger";
import { crawlAll } from "@/lib/scraper/crawl";

export const maxDuration = 60; // Vercel 함수 실행 시간 제한(초)

/** 한 번의 실행에서 처리할 최대 링크 수. 남은 링크는 다음 실행에서 이어서 처리된다 */
const BATCH_LIMIT = 60;

/** 새 요청을 시작할 수 있는 시간. maxDuration에서 마무리(대표가격 갱신·캐시 무효화) 여유를 뺀 값 */
const TIME_BUDGET_MS = 40_000;

export const GET = withErrorHandler(async (req: NextRequest) => {
  // Vercel Cron은 Authorization: Bearer <CRON_SECRET> 헤더를 자동으로 포함한다
  if (!hasValidCronSecret(req)) {
    logger.warn("Cron 인증 실패", { context: "cron:crawl" });
    throw AppError.fromCode("AUTH_REQUIRED", "인증이 필요합니다");
  }

  logger.info("Cron 크롤링 시작", { context: "cron:crawl" });

  const summary = await crawlAll({ limit: BATCH_LIMIT, timeBudgetMs: TIME_BUDGET_MS });

  logger.info("Cron 크롤링 완료", {
    context: "cron:crawl",
    duration: summary.duration,
    data: {
      total: summary.total,
      success: summary.success,
      failed: summary.failed,
      skipped: summary.skipped,
    },
  });

  return NextResponse.json({
    total: summary.total,
    success: summary.success,
    failed: summary.failed,
    skipped: summary.skipped,
    duration: summary.duration,
  });
});
