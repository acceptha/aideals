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
import { crawlAll, PLATFORM_DELAY_MS } from "@/lib/scraper/crawl";

export const maxDuration = 60; // Vercel 함수 실행 시간 제한(초)

/** 새 요청을 시작할 수 있는 시간. maxDuration에서 마무리(대표가격 갱신·캐시 무효화) 여유를 뺀 값 */
const TIME_BUDGET_MS = 40_000;

/**
 * 요청 1건의 응답 시간 추정치(ms). 실측값이 아니라 배치 크기를 정하기 위한 가정이다.
 * 실제보다 짧게 잡는 쪽이 안전하다 — 배치가 조금 남는 것은 문제없지만(아래 참고), 모자라면 시간 예산을 버린다.
 */
const ESTIMATED_FETCH_MS = 500;

/**
 * 한 번의 실행에서 조회할 최대 링크 수 — 시간 예산 안에 실제로 요청할 수 있는 건수에 맞춘다.
 *
 * 같은 플랫폼의 링크는 순차 요청이므로 1건당 (요청 간 딜레이 + 응답 시간)이 든다:
 *   40,000ms ÷ (1,500ms + 500ms) = 20건
 * 응답이 즉시 오더라도 40,000 ÷ 1,500 ≈ 27건이 상한이다 (이전 값 60은 절반 이상이 요청되지 못했다).
 *
 * 시간 안에 못 돈 링크는 시도 시각이 남지 않아 다음 실행에서 먼저 처리되므로, 추정이 빗나가도 누락은 없다.
 * 크롤링 가능한 플랫폼이 늘어나면 플랫폼 간에는 병렬이므로 그 수만큼 늘릴 수 있다 (현재 1곳, docs/crawler.md).
 */
const BATCH_LIMIT = Math.floor(TIME_BUDGET_MS / (PLATFORM_DELAY_MS + ESTIMATED_FETCH_MS));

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
