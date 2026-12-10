import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { RouteContext } from "@/lib/api/withErrorHandler";

// ── env mock ──
const mockEnv = { CRON_SECRET: "test-cron-secret-1234567890" };
vi.mock("@/lib/env", () => ({
  env: new Proxy({} as Record<string, string | undefined>, {
    get: (_, key: string) => mockEnv[key as keyof typeof mockEnv],
  }),
}));

// ── crawlAll mock ──
const mockCrawlAll = vi.fn();
const PLATFORM_DELAY_MS = 1500;
// 고정 로그 메시지는 crawl.ts의 실제 값과 같아야 한다 (crawl.test.ts가 문구를 고정한다)
const RUN_FAILED_LOG = "[CRAWL_RUN_FAILED] 크롤링 실행 전체 실패";
const RUN_PARTIAL_LOG = "[CRAWL_RUN_PARTIAL] 크롤링 실행 일부 실패";
vi.mock("@/lib/scraper/crawl", () => ({
  crawlAll: (...args: unknown[]) => mockCrawlAll(...args),
  PLATFORM_DELAY_MS: 1500,
  CRAWL_RUN_FAILED_LOG: "[CRAWL_RUN_FAILED] 크롤링 실행 전체 실패",
  CRAWL_RUN_PARTIAL_LOG: "[CRAWL_RUN_PARTIAL] 크롤링 실행 일부 실패",
}));

// ── logger mock ──
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { logger } from "@/lib/logger";
import { GET } from "./route";

const createReq = (token?: string) => {
  const headers: Record<string, string> = {};
  if (token) headers["authorization"] = `Bearer ${token}`;
  return new NextRequest("http://localhost:3000/api/cron/crawl", { headers });
};

const dummyCtx: RouteContext = { params: Promise.resolve({}) };

const VALID_TOKEN = "test-cron-secret-1234567890";

const NO_SKIPS = {
  searchUrl: 0,
  unsupportedPlatform: 0,
  urlNotAllowed: 0,
  platformHalted: 0,
  timeBudget: 0,
};

/** crawlAll이 돌려주는 요약. 지정하지 않은 값은 "대상 없음" 상태다 */
const makeSummary = (overrides: Record<string, unknown> = {}) => ({
  total: 0,
  success: 0,
  failed: 0,
  skipped: 0,
  skippedByReason: NO_SKIPS,
  haltedPlatforms: [],
  stoppedByTimeBudget: false,
  status: "empty",
  duration: 0,
  results: [],
  ...overrides,
});

describe("GET /api/cron/crawl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.CRON_SECRET = "test-cron-secret-1234567890";
  });

  it("유효한 토큰이면 크롤링을 실행하고 요약을 반환한다", async () => {
    mockCrawlAll.mockResolvedValue(
      makeSummary({ total: 5, success: 4, failed: 1, status: "partial", duration: 3200 }),
    );

    const res = await GET(createReq("test-cron-secret-1234567890"), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.total).toBe(5);
    expect(body.success).toBe(4);
    expect(body.failed).toBe(1);
    // 실행 시간 제한 안에 끝나도록 배치 크기와 시간 예산을 넘긴다
    expect(mockCrawlAll).toHaveBeenCalledWith({
      limit: expect.any(Number),
      timeBudgetMs: expect.any(Number),
    });
  });

  it("배치 크기는 시간 예산 안에 순차 요청할 수 있는 건수를 넘지 않는다", async () => {
    mockCrawlAll.mockResolvedValue(makeSummary());

    await GET(createReq("test-cron-secret-1234567890"), dummyCtx);

    const { limit, timeBudgetMs } = mockCrawlAll.mock.calls[0][0] as {
      limit: number;
      timeBudgetMs: number;
    };
    // 응답이 즉시 온다고 해도 요청 간 딜레이 때문에 이 건수가 상한이다
    const maxRequests = Math.floor(timeBudgetMs / PLATFORM_DELAY_MS) + 1;
    expect(limit).toBe(20);
    expect(limit).toBeLessThanOrEqual(maxRequests);
    // 함수 실행 제한(60초) 안에 마무리할 여유가 있어야 한다
    expect(timeBudgetMs).toBeLessThan(60_000);
  });

  it("토큰이 없으면 401을 반환한다", async () => {
    const res = await GET(createReq(), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(body.code).toBe("AUTH_REQUIRED");
    expect(mockCrawlAll).not.toHaveBeenCalled();
  });

  it("잘못된 토큰이면 401을 반환한다", async () => {
    const res = await GET(createReq("wrong-token"), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(body.code).toBe("AUTH_REQUIRED");
    expect(mockCrawlAll).not.toHaveBeenCalled();
  });

  it("CRON_SECRET이 설정되지 않으면 401을 반환한다", async () => {
    mockEnv.CRON_SECRET = undefined as unknown as string;

    const res = await GET(createReq("any-token"), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(body.code).toBe("AUTH_REQUIRED");
  });

  it("크롤링 중 에러가 발생하면 500을 반환한다", async () => {
    mockCrawlAll.mockRejectedValue(new Error("DB 연결 실패"));

    const res = await GET(createReq("test-cron-secret-1234567890"), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(500);
    expect(body.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.message).toBe("서버 내부 오류가 발생했습니다");
    // 예외로 중단된 실행도 같은 고정 메시지로 찾을 수 있다
    expect(logger.error).toHaveBeenCalledWith(
      RUN_FAILED_LOG,
      expect.objectContaining({
        context: "cron:crawl",
        data: expect.objectContaining({ reason: "exception", error: "DB 연결 실패" }),
      }),
    );
  });

  it("시도한 요청이 모두 실패하면 502와 요약이 담긴 에러 본문을 반환하고 고정 메시지로 error 로그를 남긴다", async () => {
    const skippedByReason = { ...NO_SKIPS, platformHalted: 17 };
    mockCrawlAll.mockResolvedValue(
      makeSummary({
        total: 20,
        failed: 3,
        skipped: 17,
        skippedByReason,
        haltedPlatforms: ["wconcept"],
        status: "failed",
        duration: 5200,
        results: [{ linkId: "link-1", error: "https://shop.test/secret 접근 실패" }],
      }),
    );

    const res = await GET(createReq(VALID_TOKEN), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(502);
    expect(body).toMatchObject({ status: 502, code: "SCRAPER_RUN_FAILED" });
    expect(body.message).toEqual(expect.any(String));
    expect(body.details).toEqual({
      status: "failed",
      total: 20,
      success: 0,
      failed: 3,
      skipped: 17,
      skippedByReason,
      haltedPlatforms: ["wconcept"],
      stoppedByTimeBudget: false,
      duration: 5200,
    });
    expect(logger.error).toHaveBeenCalledWith(
      RUN_FAILED_LOG,
      expect.objectContaining({
        context: "cron:crawl",
        data: expect.objectContaining({
          reason: "all_requests_failed",
          status: "failed",
          failed: 3,
          haltedPlatforms: ["wconcept"],
        }),
      }),
    );
    // 링크별 결과(URL이 섞인 메시지)는 응답에도 로그에도 싣지 않는다
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain("secret");
  });

  it("성공과 실패가 섞이면 200과 partial을 반환하고 warn 로그를 남긴다", async () => {
    const skippedByReason = { ...NO_SKIPS, timeBudget: 2 };
    mockCrawlAll.mockResolvedValue(
      makeSummary({
        total: 8,
        success: 4,
        failed: 2,
        skipped: 2,
        skippedByReason,
        stoppedByTimeBudget: true,
        status: "partial",
        duration: 40100,
      }),
    );

    const res = await GET(createReq(VALID_TOKEN), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      status: "partial",
      total: 8,
      success: 4,
      failed: 2,
      skipped: 2,
      skippedByReason,
      haltedPlatforms: [],
      stoppedByTimeBudget: true,
      duration: 40100,
    });
    expect(logger.warn).toHaveBeenCalledWith(
      RUN_PARTIAL_LOG,
      expect.objectContaining({
        context: "cron:crawl",
        data: expect.objectContaining({ status: "partial", failed: 2 }),
      }),
    );
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("시도할 요청이 없으면 200과 empty를 반환하고 경고·에러 로그를 남기지 않는다", async () => {
    const skippedByReason = { ...NO_SKIPS, searchUrl: 3 };
    mockCrawlAll.mockResolvedValue(
      makeSummary({ total: 3, skipped: 3, skippedByReason, status: "empty" }),
    );

    const res = await GET(createReq(VALID_TOKEN), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "empty", total: 3, success: 0, failed: 0, skipped: 3, skippedByReason });
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("모두 성공하면 200과 ok를 반환하고 경고·에러 로그를 남기지 않는다", async () => {
    mockCrawlAll.mockResolvedValue(
      makeSummary({ total: 5, success: 5, status: "ok", duration: 9000 }),
    );

    const res = await GET(createReq(VALID_TOKEN), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "ok", total: 5, success: 5, failed: 0, skipped: 0 });
    expect(body.results).toBeUndefined();
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });
});
