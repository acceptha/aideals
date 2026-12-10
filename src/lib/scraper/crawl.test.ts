import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Prisma mock ──
const mockFindMany = vi.fn();
const mockLinkUpdate = vi.fn();
const mockUpdateMany = vi.fn();
// 대표가격 갱신(syncRepresentativePrice)은 자체 트랜잭션 안에서 상품 행 잠금(SELECT … FOR UPDATE)과
// UPDATE … RETURNING 두 문장을 실행한다. 트랜잭션 클라이언트의 $queryRaw도 같은 mock으로 받는다
const mockQueryRaw = vi.fn();
/** 상품 한 건의 대표가격 갱신이 실행하는 문장 수 (잠금 + 갱신) */
const SYNC_STATEMENTS = 2;
vi.mock("@/lib/prisma", () => ({
  prisma: {
    purchaseLink: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
      update: (...args: unknown[]) => mockLinkUpdate(...args),
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
    },
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ $queryRaw: (...args: unknown[]) => mockQueryRaw(...args) }),
  },
}));

// ── Cache mock ──
const mockInvalidateCache = vi.fn();
vi.mock("@/lib/cache", () => ({
  invalidateCache: (...args: unknown[]) => mockInvalidateCache(...args),
  CACHE_TTL: { CATEGORY: 86400, STYLE_DETAIL: 600, PRODUCT_DETAIL: 600, LIST: 300, PRICE: 180 },
  withCache: vi.fn(),
  buildCacheKey: vi.fn(),
}));

// ── Logger mock ──
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

// ── Registry mock ──
// 엔진 테스트는 실제 플랫폼 파서와 분리한다. 가짜 파서는 "가격|재고" 형식의 본문을 읽는다.
// 본문이 "throw"이면 파서 내부 버그처럼 예외를 던진다.
// siteA는 표기가 두 가지("가게a", "shop-a")이고 siteB는 별도 사이트다.
const PARSER_CRASH_HTML = "throw";
const fakeScraper = (platform: string, allowedHosts: string[]) => ({
  platform,
  allowedHosts,
  parseProductDetail: (html: string) => {
    if (html === PARSER_CRASH_HTML) throw new Error("파서 내부 오류");
    const match = /^(\d+)\|(in|out)$/.exec(html.trim());
    if (!match) return null;
    return { price: Number(match[1]), inStock: match[2] === "in" };
  },
});
const scrapers: Record<string, ReturnType<typeof fakeScraper>> = {
  "가게a": fakeScraper("siteA", ["shop-a.test"]),
  "shop-a": fakeScraper("siteA", ["shop-a.test"]),
  "가게b": fakeScraper("siteB", ["shop-b.test"]),
};
vi.mock("./registry", () => ({
  getScraperByPlatform: (name: string) => scrapers[name.trim().toLowerCase()] ?? null,
  getSupportedPlatforms: () => Object.keys(scrapers),
}));

import { logger } from "@/lib/logger";
import {
  crawlLink,
  crawlAll,
  fetchHtml,
  CRAWL_RUN_FAILED_LOG,
  CRAWL_RUN_PARTIAL_LOG,
  type CrawlSummary,
} from "./crawl";

// ── 테스트용 응답 본문 ──
const DETAIL_HTML = "45000|in";
const SOLD_OUT_HTML = "30000|out";

const UNPARSEABLE_HTML = `<div>아무 내용 없음</div>`;

const makeLink = (overrides: Partial<{
  id: string;
  productId: string;
  platformName: string;
  productUrl: string;
  price: number;
  inStock: boolean;
}> = {}) => ({
  id: "link-1",
  productId: "prod-1",
  platformName: "가게A",
  productUrl: "https://shop-a.test/products/12345",
  price: 50000,
  inStock: true,
  ...overrides,
});

/** 테스트에서는 플랫폼 간 딜레이 없이 실행한다 */
const run = (fetchFn: (url: string) => Promise<string>, options: object = {}) =>
  crawlAll({ fetchFn, platformDelayMs: 0, ...options });

/** 시도 시각 기록(updateMany)에 넘어간 링크 id. 호출이 없었으면 빈 배열 */
const attemptedIds = (callIndex = 0): string[] => {
  const call = mockUpdateMany.mock.calls[callIndex] as [{ where: { id: { in: string[] } } }] | undefined;
  return call ? call[0].where.id.in : [];
};

// ── 시간 예산 테스트용 (가짜 타이머) ──
const FETCH_MS = 1000;
const DELAY_MS = 500;
/** 요청 1건 = 딜레이 500ms + 응답 1000ms. 이 예산으로는 2건까지만 시작할 수 있다 (0ms, 1500ms 시작 → 3000ms에 마감 초과) */
const BUDGET_FOR_TWO_MS = 2000;

/** FETCH_MS 뒤에 응답하는 fetch. failUrls에 포함된 URL은 같은 시간 뒤에 실패한다 */
const slowFetch = (failUrls: string[] = []) =>
  vi.fn().mockImplementation(
    (url: string) =>
      new Promise<string>((resolve, reject) =>
        setTimeout(
          () => (failUrls.includes(url) ? reject(new Error("HTTP 500")) : resolve(DETAIL_HTML)),
          FETCH_MS,
        ),
      ),
  );

/** 가짜 타이머를 끝까지 돌리며 crawlAll을 실행한다 */
const runTimed = async (fetchFn: (url: string) => Promise<string>, options: object = {}) => {
  const pending = crawlAll({
    fetchFn,
    platformDelayMs: DELAY_MS,
    timeBudgetMs: BUDGET_FOR_TWO_MS,
    ...options,
  });
  await vi.runAllTimersAsync();
  return pending;
};

const productUrl = (n: number | string) => `https://shop-a.test/products/${n}`;

const SEARCH_URL = "https://shop-a.test/search/goods?keyword=a";

/** 건너뛴 사유별 건수의 합 */
const sumOfSkipReasons = (summary: CrawlSummary): number =>
  Object.values(summary.skippedByReason).reduce((sum, count) => sum + count, 0);

/** 요약의 수치가 서로 맞는지 확인한다: skipped = 사유별 합, total = 성공 + 실패 + 스킵 = 결과 수 */
const expectConsistentSummary = (summary: CrawlSummary): void => {
  expect(summary.skipped).toBe(sumOfSkipReasons(summary));
  expect(summary.success + summary.failed + summary.skipped).toBe(summary.total);
  expect(summary.results).toHaveLength(summary.total);
  expect(summary.stoppedByTimeBudget).toBe(summary.skippedByReason.timeBudget > 0);
};

beforeEach(() => {
  // clearAllMocks는 구현을 지우지 않으므로 이전 테스트의 구현이 남지 않게 reset한다
  mockFindMany.mockReset();
  mockUpdateMany.mockReset();
  vi.clearAllMocks();
  mockLinkUpdate.mockResolvedValue({});
  mockUpdateMany.mockResolvedValue({ count: 0 });
  mockQueryRaw.mockResolvedValue([{ styleId: "style-1" }]);
});

afterEach(() => {
  vi.useRealTimers();
});

// ─── crawlLink ───

describe("crawlLink", () => {
  it("HTML 파싱 성공 시 DB를 업데이트하고 성공 결과를 반환한다", async () => {
    const fetchFn = vi.fn().mockResolvedValue(DETAIL_HTML);
    const link = makeLink();

    const result = await crawlLink(link, fetchFn);

    expect(result.success).toBe(true);
    expect(result.newPrice).toBe(45000);
    expect(result.oldPrice).toBe(50000);
    expect(result.changed).toBe(true);
    expect(fetchFn).toHaveBeenCalledWith(link.productUrl);
    expect(mockLinkUpdate).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: expect.objectContaining({
        price: 45000,
        inStock: true,
      }),
    });
  });

  it("품절 상품이면 inStock을 false로 업데이트한다", async () => {
    const fetchFn = vi.fn().mockResolvedValue(SOLD_OUT_HTML);

    const result = await crawlLink(makeLink(), fetchFn);

    expect(result.success).toBe(true);
    expect(mockLinkUpdate).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: expect.objectContaining({ inStock: false }),
    });
  });

  it("가격은 같아도 재고 상태가 바뀌면 changed로 표시한다", async () => {
    const fetchFn = vi.fn().mockResolvedValue(SOLD_OUT_HTML);

    const result = await crawlLink(makeLink({ price: 30000, inStock: true }), fetchFn);

    expect(result.newPrice).toBe(30000);
    expect(result.changed).toBe(true);
  });

  it("가격과 재고가 모두 같으면 changed가 false다", async () => {
    const fetchFn = vi.fn().mockResolvedValue(DETAIL_HTML);

    const result = await crawlLink(makeLink({ price: 45000, inStock: true }), fetchFn);

    expect(result.success).toBe(true);
    expect(result.changed).toBe(false);
  });

  it("지원하지 않는 플랫폼이면 실패 결과를 반환한다", async () => {
    const fetchFn = vi.fn();

    const result = await crawlLink(makeLink({ platformName: "알리익스프레스" }), fetchFn);

    expect(result.success).toBe(false);
    expect(result.error).toContain("지원하지 않는 플랫폼");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("검색 페이지 URL이면 fetch 없이 건너뛴다", async () => {
    const fetchFn = vi.fn();
    const link = makeLink({
      productUrl: "https://shop-a.test/search/goods?keyword=%EC%BD%94%ED%8A%B8",
    });

    const result = await crawlLink(link, fetchFn);

    expect(result.success).toBe(false);
    expect(result.error).toContain("검색 페이지 URL");
    expect(fetchFn).not.toHaveBeenCalled();
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ["다른 호스트", "https://evil.test/products/1"],
    ["허용 호스트의 다른 서브도메인", "https://m.shop-a.test/products/1"],
    ["허용 호스트로 끝나는 다른 도메인", "https://shop-a.test.evil.test/products/1"],
    ["IP 리터럴", "https://127.0.0.1/products/1"],
    ["클라우드 메타데이터 주소", "http://169.254.169.254/latest/meta-data/"],
    ["IPv6 리터럴", "https://[::1]/products/1"],
    ["http URL", "http://shop-a.test/products/1"],
    ["기본 포트가 아닌 URL", "https://shop-a.test:8443/products/1"],
    ["인증 정보가 붙은 URL", "https://user:pw@shop-a.test/products/1"],
    ["해석할 수 없는 URL", "not a url"],
  ])("%s는 fetch 없이 건너뛰고 에러 코드를 남기지 않는다", async (_label, url) => {
    const fetchFn = vi.fn();

    const result = await crawlLink(makeLink({ productUrl: url }), fetchFn);

    expect(result.success).toBe(false);
    expect(result.errorCode).toBeUndefined();
    expect(result.error).toContain("요청할 수 없는 구매처 URL");
    expect(fetchFn).not.toHaveBeenCalled();
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it("허용되지 않은 호스트는 링크 id와 호스트만 warn으로 한 번 남기고, 경로·쿼리는 남기지 않는다", async () => {
    const link = makeLink({ productUrl: "https://evil.test/secret-path?token=abc123" });

    const result = await crawlLink(link, vi.fn());

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        data: expect.objectContaining({ linkId: "link-1", host: "evil.test" }),
      }),
    );
    const logged = JSON.stringify(vi.mocked(logger.warn).mock.calls) + (result.error ?? "");
    expect(logged).not.toContain("secret-path");
    expect(logged).not.toContain("abc123");
  });

  it("호스트 대소문자만 다른 허용 호스트 URL은 요청한다", async () => {
    const fetchFn = vi.fn().mockResolvedValue(DETAIL_HTML);

    const result = await crawlLink(makeLink({ productUrl: "https://SHOP-A.test/products/1" }), fetchFn);

    expect(result.success).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("다른 플랫폼의 허용 호스트는 이 플랫폼에서 요청하지 않는다", async () => {
    const fetchFn = vi.fn();

    const result = await crawlLink(
      makeLink({ platformName: "가게A", productUrl: "https://shop-b.test/products/1" }),
      fetchFn,
    );

    expect(result.success).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fetch 실패 시 SCRAPER_TARGET_UNREACHABLE 에러 코드를 반환한다", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error("네트워크 오류"));

    const result = await crawlLink(makeLink(), fetchFn);

    expect(result.success).toBe(false);
    expect(result.error).toContain("네트워크 오류");
    expect(result.errorCode).toBe("SCRAPER_TARGET_UNREACHABLE");
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it("파싱 결과가 null이면 SCRAPER_PARSE_FAILED 에러 코드를 반환한다", async () => {
    const fetchFn = vi.fn().mockResolvedValue(UNPARSEABLE_HTML);

    const result = await crawlLink(makeLink(), fetchFn);

    expect(result.success).toBe(false);
    expect(result.error).toContain("파싱 실패");
    expect(result.errorCode).toBe("SCRAPER_PARSE_FAILED");
  });

  it("가격을 0으로 읽으면 파싱 실패로 처리하고 DB를 건드리지 않는다", async () => {
    const zeroPriceHtml = "0|in";
    const fetchFn = vi.fn().mockResolvedValue(zeroPriceHtml);

    const result = await crawlLink(makeLink(), fetchFn);

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPER_PARSE_FAILED");
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it("DB 업데이트 실패 시 INTERNAL_SERVER_ERROR 에러 코드를 반환한다", async () => {
    const fetchFn = vi.fn().mockResolvedValue(DETAIL_HTML);
    mockLinkUpdate.mockRejectedValueOnce(new Error("DB 연결 오류"));

    const result = await crawlLink(makeLink(), fetchFn);

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("INTERNAL_SERVER_ERROR");
    expect(result.newPrice).toBe(45000);
  });
});

// ─── crawlAll ───

describe("crawlAll", () => {
  it("배치를 크롤링하고 요약 결과를 반환한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", price: 50000 }),
      makeLink({ id: "link-2", productId: "prod-1", price: 60000 }),
    ]);

    const summary = await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(summary.total).toBe(2);
    expect(summary.success).toBe(2);
    expect(summary.failed).toBe(0);
    expect(summary.skipped).toBe(0);
    expect(summary.duration).toBeGreaterThanOrEqual(0);
  });

  it("지원 플랫폼만, 오래전에 시도한 순으로 limit개 조회한다", async () => {
    mockFindMany.mockResolvedValue([]);

    await run(vi.fn(), { limit: 30 });

    const query = mockFindMany.mock.calls[0][0];
    expect(query.take).toBe(30);
    expect(query.orderBy[0]).toEqual({ lastAttemptedAt: { sort: "asc", nulls: "first" } });
    expect(query.where.platformName.in).toContain("가게a");
    expect(query.where.platformName.mode).toBe("insensitive");
  });

  it("요청한 링크는 성공·실패와 무관하게 시도 시각을 한 번의 쿼리로 기록한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productUrl: productUrl(1) }),
      makeLink({ id: "link-2", productUrl: productUrl(2) }),
    ]);
    const fetchFn = vi.fn().mockImplementation((url: string) =>
      url === productUrl(1) ? Promise.reject(new Error("HTTP 500")) : Promise.resolve(DETAIL_HTML),
    );

    const summary = await run(fetchFn);

    expect(summary).toMatchObject({ success: 1, failed: 1 });
    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["link-1", "link-2"] } },
      data: { lastAttemptedAt: expect.any(Date) },
    });
  });

  it("검색 페이지 URL로 건너뛴 링크도 시도 시각을 기록해 큐 앞을 막지 않게 한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productUrl: "https://shop-a.test/search/goods?keyword=a" }),
      makeLink({ id: "link-2", productUrl: productUrl(2) }),
    ]);

    await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(attemptedIds().sort()).toEqual(["link-1", "link-2"]);
  });

  it("시간 제한으로 건너뛴 링크에는 시도 시각을 기록하지 않는다", async () => {
    vi.useFakeTimers();
    mockFindMany.mockResolvedValue([
      makeLink({ id: "search-1", productUrl: "https://shop-a.test/search/goods?keyword=a" }),
      ...[1, 2, 3, 4].map((n) => makeLink({ id: `link-${n}`, productUrl: productUrl(n) })),
    ]);
    // 첫 요청은 실패, 두 번째는 성공. 세 번째부터는 시간 예산을 넘겨 요청하지 않는다
    const fetchFn = slowFetch([productUrl(1)]);

    const summary = await runTimed(fetchFn);

    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(summary).toMatchObject({ total: 5, success: 1, failed: 1, skipped: 3 });
    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
    // 검색 URL 스킵 + 실패한 요청 + 성공한 요청만 포함, 시간 제한으로 못 돈 link-3·link-4는 제외
    expect(attemptedIds().sort()).toEqual(["link-1", "link-2", "search-1"]);
  });

  it("시간 제한으로 못 돈 링크는 다음 실행에서 먼저 선택되어 배치 뒤쪽 링크도 차례가 온다", async () => {
    vi.useFakeTimers();
    // lastAttemptedAt 오름차순(null 우선) → id 순 조회와 updateMany를 흉내 내는 메모리 큐
    const rows = [1, 2, 3, 4, 5].map((n) => ({
      ...makeLink({ id: `link-${n}`, productId: `prod-${n}`, productUrl: productUrl(n) }),
      lastAttemptedAt: null as Date | null,
    }));
    mockFindMany.mockImplementation(async ({ take }: { take?: number }) =>
      [...rows]
        .sort(
          (a, b) =>
            (a.lastAttemptedAt?.getTime() ?? -1) - (b.lastAttemptedAt?.getTime() ?? -1) ||
            a.id.localeCompare(b.id),
        )
        .slice(0, take),
    );
    mockUpdateMany.mockImplementation(
      async (args: { where: { id: { in: string[] } }; data: { lastAttemptedAt: Date } }) => {
        for (const row of rows) {
          if (args.where.id.in.includes(row.id)) row.lastAttemptedAt = args.data.lastAttemptedAt;
        }
        return { count: args.where.id.in.length };
      },
    );
    const fetchFn = slowFetch();

    // 배치(5건)가 한 번에 돌 수 있는 양(2건)보다 크다
    await runTimed(fetchFn, { limit: 5 });
    await runTimed(fetchFn, { limit: 5 });
    await runTimed(fetchFn, { limit: 5 });

    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual([
      productUrl(1),
      productUrl(2),
      productUrl(3),
      productUrl(4),
      productUrl(5),
      productUrl(1),
    ]);
    expect(attemptedIds(0)).toEqual(["link-1", "link-2"]);
    expect(attemptedIds(1)).toEqual(["link-3", "link-4"]);
    expect(attemptedIds(2)).toEqual(["link-5", "link-1"]);
  });

  it("플랫폼 연속 실패로 건너뛴 링크에는 시도 시각을 기록하지 않아 다음 실행에서 다시 시도한다", async () => {
    mockFindMany.mockResolvedValue(
      [1, 2, 3, 4, 5].map((n) => makeLink({ id: `link-${n}`, productUrl: productUrl(n) })),
    );

    await run(vi.fn().mockRejectedValue(new Error("HTTP 403")));

    expect(attemptedIds()).toEqual(["link-1", "link-2", "link-3"]);
  });

  it("요청한 링크가 하나도 없으면 시도 시각을 기록하지 않는다", async () => {
    mockFindMany.mockResolvedValue([makeLink({ id: "link-1" })]);
    const fetchFn = vi.fn();

    const summary = await run(fetchFn, { timeBudgetMs: 0 });

    expect(fetchFn).not.toHaveBeenCalled();
    expect(summary.skipped).toBe(1);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("한 링크 처리 중 예외가 나도 그때까지 처리한 링크의 시도 시각은 기록하고 예외를 다시 던진다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productUrl: productUrl(1) }),
      makeLink({ id: "link-2", productUrl: productUrl(2) }),
      makeLink({ id: "link-3", productUrl: productUrl(3) }),
      makeLink({ id: "b-1", platformName: "가게B", productUrl: "https://shop-b.test/products/9" }),
    ]);
    const fetchFn = vi.fn().mockImplementation((url: string) =>
      Promise.resolve(url === productUrl(2) ? PARSER_CRASH_HTML : DETAIL_HTML),
    );

    await expect(run(fetchFn)).rejects.toThrow("파서 내부 오류");

    // 예외를 낸 link-2까지 포함 (큐 맨 앞에 남아 매 실행을 막지 않게), 요청하지 못한 link-3은 제외
    expect(attemptedIds().sort()).toEqual(["b-1", "link-1", "link-2"]);
  });

  it("시도 시각 기록이 실패해도 가격 변경의 대표가격 갱신은 마친 뒤 에러를 던진다", async () => {
    mockFindMany.mockResolvedValue([makeLink({ id: "link-1", productId: "prod-1", price: 50000 })]);
    mockUpdateMany.mockRejectedValue(new Error("DB 연결 오류"));

    await expect(run(vi.fn().mockResolvedValue(DETAIL_HTML))).rejects.toThrow("DB 연결 오류");

    expect(mockQueryRaw).toHaveBeenCalledTimes(SYNC_STATEMENTS);
    expect(mockInvalidateCache).toHaveBeenCalledWith("product:prod-1*");
  });

  it("가격 변경 시 대표가격을 갱신하고 해당 상품·스타일 상품 목록·검색 캐시를 무효화한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", price: 50000 }),
    ]);

    await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(mockQueryRaw).toHaveBeenCalledTimes(SYNC_STATEMENTS);
    expect(mockInvalidateCache).toHaveBeenCalledWith("product:prod-1*");
    expect(mockInvalidateCache).toHaveBeenCalledWith("style:style-1:products*");
    expect(mockInvalidateCache).toHaveBeenCalledWith("search:*");
    expect(mockInvalidateCache).toHaveBeenCalledTimes(3);
  });

  it("여러 상품이 바뀌어도 스타일 상품 목록은 스타일당 한 번, 검색은 실행당 한 번만 무효화한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", productUrl: "https://shop-a.test/products/1" }),
      makeLink({ id: "link-2", productId: "prod-2", productUrl: "https://shop-a.test/products/2" }),
      makeLink({ id: "link-3", productId: "prod-3", productUrl: "https://shop-a.test/products/3" }),
    ]);

    await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    const patterns = mockInvalidateCache.mock.calls.map(([pattern]) => pattern);
    expect(patterns.filter((p) => p === "search:*")).toHaveLength(1);
    expect(patterns.filter((p) => p === "style:style-1:products*")).toHaveLength(1);
    expect(patterns).toHaveLength(5);
  });

  it("품절로만 바뀌어도 대표가격을 다시 계산한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", price: 30000, inStock: true }),
    ]);

    await run(vi.fn().mockResolvedValue(SOLD_OUT_HTML));

    expect(mockQueryRaw).toHaveBeenCalledTimes(SYNC_STATEMENTS);
  });

  it("가격·재고가 그대로여도 크롤링에 성공한 상품은 대표가격을 다시 맞추고, 바뀐 게 없으면 캐시는 무효화하지 않는다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", price: 45000 }),
    ]);
    mockQueryRaw
      .mockResolvedValueOnce([{ previousPrice: 45000 }])
      .mockResolvedValueOnce([{ styleId: "style-1", price: 45000 }]);

    const summary = await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(summary.results[0]).toMatchObject({ success: true, changed: false });
    expect(mockQueryRaw).toHaveBeenCalledTimes(SYNC_STATEMENTS);
    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });

  it("링크는 그대로여도 대표가격이 어긋나 있었으면 바로잡고 캐시를 무효화한다", async () => {
    // 이전 실행에서 링크 가격은 갱신됐지만 대표가격 동기화가 실패(또는 중단)한 상품
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", price: 45000 }),
    ]);
    mockQueryRaw
      .mockResolvedValueOnce([{ previousPrice: 50000 }])
      .mockResolvedValueOnce([{ styleId: "style-1", price: 45000 }]);

    await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(mockQueryRaw).toHaveBeenCalledTimes(SYNC_STATEMENTS);
    expect(mockInvalidateCache).toHaveBeenCalledWith("product:prod-1*");
    expect(mockInvalidateCache).toHaveBeenCalledWith("style:style-1:products*");
    expect(mockInvalidateCache).toHaveBeenCalledWith("search:*");
    expect(mockInvalidateCache).toHaveBeenCalledTimes(3);
  });

  it("바뀐 상품과 그대로인 상품이 섞여 있으면 전부 동기화하되 바뀐 상품의 캐시만 무효화한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", price: 50000, productUrl: productUrl(1) }),
      makeLink({ id: "link-2", productId: "prod-2", price: 45000, productUrl: productUrl(2) }),
    ]);

    await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(mockQueryRaw).toHaveBeenCalledTimes(SYNC_STATEMENTS * 2);
    expect(mockInvalidateCache).toHaveBeenCalledWith("product:prod-1*");
    expect(mockInvalidateCache).not.toHaveBeenCalledWith("product:prod-2*");
    expect(mockInvalidateCache).toHaveBeenCalledTimes(3);
  });

  it("크롤링에 실패한 링크의 상품은 대표가격을 다시 계산하지 않는다", async () => {
    mockFindMany.mockResolvedValue([makeLink({ id: "link-1", productId: "prod-1" })]);

    await run(vi.fn().mockRejectedValue(new Error("HTTP 500")));

    expect(mockQueryRaw).not.toHaveBeenCalled();
    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });

  it("검색 페이지 URL 링크는 요청 없이 skipped로 카운트한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productUrl: "https://shop-a.test/store/search?keyword=a" }),
      makeLink({ id: "link-2", productUrl: "https://shop-a.test/products/2" }),
    ]);
    const fetchFn = vi.fn().mockResolvedValue(DETAIL_HTML);

    const summary = await run(fetchFn);

    expect(summary.skipped).toBe(1);
    expect(summary.success).toBe(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith("https://shop-a.test/products/2");
  });

  it("허용되지 않은 호스트·IP·http 링크는 요청 없이 skipped로 세고, 몇 건이어도 플랫폼을 중단시키지 않는다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "bad-1", productUrl: "https://evil.test/products/1" }),
      makeLink({ id: "bad-2", productUrl: "https://10.0.0.5/admin" }),
      makeLink({ id: "bad-3", productUrl: "http://shop-a.test/products/3" }),
      makeLink({ id: "bad-4", productUrl: "http://169.254.169.254/latest/meta-data/" }),
      makeLink({ id: "link-5", productUrl: productUrl(5) }),
      makeLink({ id: "link-6", productUrl: productUrl(6) }),
    ]);
    const fetchFn = vi.fn().mockResolvedValue(DETAIL_HTML);

    const summary = await run(fetchFn);

    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual([productUrl(5), productUrl(6)]);
    expect(summary).toMatchObject({ total: 6, success: 2, failed: 0, skipped: 4 });
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(4);
  });

  it("허용되지 않은 호스트로 건너뛴 링크는 연속 실패 횟수에 넣지 않는다", async () => {
    // 실패 2건 사이에 거부 링크가 여러 건 있어도 임계치(3)에 도달하지 않아 마지막 링크까지 요청한다
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productUrl: productUrl(1) }),
      makeLink({ id: "bad-1", productUrl: "https://evil.test/1" }),
      makeLink({ id: "bad-2", productUrl: "https://192.168.0.1/2" }),
      makeLink({ id: "link-2", productUrl: productUrl(2) }),
      makeLink({ id: "bad-3", productUrl: "http://shop-a.test/products/3" }),
      makeLink({ id: "link-3", productUrl: productUrl(3) }),
    ]);
    const fetchFn = vi.fn().mockImplementation((url: string) =>
      url === productUrl(3) ? Promise.resolve(DETAIL_HTML) : Promise.reject(new Error("HTTP 500")),
    );

    const summary = await run(fetchFn);

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(summary).toMatchObject({ success: 1, failed: 2, skipped: 3 });
  });

  it("허용되지 않은 호스트로 건너뛴 링크도 시도 시각을 기록해 큐 앞을 막지 않게 한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "bad-1", productUrl: "https://evil.test/products/1" }),
      makeLink({ id: "link-2", productUrl: productUrl(2) }),
    ]);

    await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(attemptedIds().sort()).toEqual(["bad-1", "link-2"]);
  });

  it("링크가 없으면 빈 요약을 반환한다", async () => {
    mockFindMany.mockResolvedValue([]);

    const summary = await run(vi.fn());

    expect(summary).toMatchObject({ total: 0, success: 0, failed: 0, skipped: 0 });
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it("서로 다른 플랫폼을 모두 크롤링한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", platformName: "가게A", productUrl: "https://shop-a.test/products/1" }),
      makeLink({ id: "link-2", productId: "prod-2", platformName: "가게B", productUrl: "https://shop-b.test/products/2" }),
    ]);
    const fetchFn = vi.fn().mockResolvedValue(DETAIL_HTML);

    const summary = await run(fetchFn);

    expect(summary.total).toBe(2);
    expect(summary.success).toBe(2);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("같은 사이트의 다른 표기는 하나의 플랫폼으로 묶어 연속 실패를 함께 센다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", platformName: "가게A", productUrl: "https://shop-a.test/products/1" }),
      makeLink({ id: "link-2", platformName: "shop-a", productUrl: "https://shop-a.test/products/2" }),
      makeLink({ id: "link-3", platformName: "가게A", productUrl: "https://shop-a.test/products/3" }),
      makeLink({ id: "link-4", platformName: "shop-a", productUrl: "https://shop-a.test/products/4" }),
    ]);
    const fetchFn = vi.fn().mockRejectedValue(new Error("HTTP 403"));

    const summary = await run(fetchFn);

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(summary.skipped).toBe(1);
  });

  it("한 플랫폼이 3회 연속 실패하면 그 플랫폼의 남은 링크는 요청하지 않는다", async () => {
    mockFindMany.mockResolvedValue(
      [1, 2, 3, 4, 5].map((n) =>
        makeLink({ id: `link-${n}`, productUrl: `https://shop-a.test/products/${n}` }),
      ),
    );
    const fetchFn = vi.fn().mockRejectedValue(new Error("HTTP 403 — 사이트가 자동 요청을 차단함"));

    const summary = await run(fetchFn);

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(summary.failed).toBe(3);
    expect(summary.skipped).toBe(2);
  });

  it("한 플랫폼의 차단이 다른 플랫폼 크롤링을 막지 않는다", async () => {
    mockFindMany.mockResolvedValue([
      ...[1, 2, 3, 4].map((n) =>
        makeLink({ id: `a-${n}`, productUrl: `https://shop-a.test/products/${n}` }),
      ),
      makeLink({ id: "b-1", productId: "prod-9", platformName: "가게B", productUrl: "https://shop-b.test/products/9" }),
    ]);
    const fetchFn = vi.fn().mockImplementation((url: string) =>
      url.includes("shop-b")
        ? Promise.resolve(DETAIL_HTML)
        : Promise.reject(new Error("HTTP 403")),
    );

    const summary = await run(fetchFn);

    expect(summary.success).toBe(1);
    expect(summary.failed).toBe(3);
    expect(summary.skipped).toBe(1);
  });

  it("시간 예산을 넘기면 새 요청을 시작하지 않고, 그때까지의 변경은 반영한다", async () => {
    vi.useFakeTimers();
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", productUrl: "https://shop-a.test/products/1" }),
      makeLink({ id: "link-2", productId: "prod-2", productUrl: "https://shop-a.test/products/2" }),
    ]);
    // 첫 요청(1000ms)이 예산(500ms)보다 오래 걸린다
    const fetchFn = slowFetch();

    const summary = await runTimed(fetchFn, { timeBudgetMs: FETCH_MS / 2 });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(summary.success).toBe(1);
    expect(summary.skipped).toBe(1);
    expect(mockInvalidateCache).toHaveBeenCalledWith("product:prod-1*");
  });

  it("한 상품의 대표가격 갱신이 실패해도 나머지는 계속 처리한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", productUrl: "https://shop-a.test/products/1" }),
      makeLink({ id: "link-2", productId: "prod-2", productUrl: "https://shop-a.test/products/2" }),
    ]);
    mockQueryRaw.mockRejectedValueOnce(new Error("DB 오류"));

    const summary = await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(summary.success).toBe(2);
    expect(mockInvalidateCache).not.toHaveBeenCalledWith("product:prod-1*");
    expect(mockInvalidateCache).toHaveBeenCalledWith("product:prod-2*");
  });
});

// ─── crawlAll 실행 요약 (건너뛴 사유·중단된 플랫폼·실행 상태) ───

describe("crawlAll 실행 요약", () => {
  it("전체 실패를 알리는 고정 로그 메시지는 문서(docs/crawler.md)에 적힌 문구와 같다", () => {
    expect(CRAWL_RUN_FAILED_LOG).toBe("[CRAWL_RUN_FAILED] 크롤링 실행 전체 실패");
    expect(CRAWL_RUN_PARTIAL_LOG).toBe("[CRAWL_RUN_PARTIAL] 크롤링 실행 일부 실패");
  });

  it("모두 성공하면 status는 ok이고 건너뛴 사유는 전부 0이다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productUrl: productUrl(1) }),
      makeLink({ id: "link-2", productUrl: productUrl(2) }),
    ]);

    const summary = await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(summary.status).toBe("ok");
    expect(summary.skippedByReason).toEqual({
      searchUrl: 0,
      unsupportedPlatform: 0,
      urlNotAllowed: 0,
      platformHalted: 0,
      timeBudget: 0,
    });
    expect(summary.haltedPlatforms).toEqual([]);
    expect(summary.stoppedByTimeBudget).toBe(false);
    expectConsistentSummary(summary);
  });

  it("검색 URL과 요청할 수 없는 URL을 사유별로 따로 센다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "search-1", productUrl: SEARCH_URL }),
      makeLink({ id: "search-2", productUrl: "https://shop-a.test/store/search?keyword=b" }),
      makeLink({ id: "bad-1", productUrl: "https://evil.test/products/1" }),
      makeLink({ id: "bad-2", productUrl: "http://shop-a.test/products/2" }),
      makeLink({ id: "bad-3", productUrl: "https://10.0.0.5/admin" }),
      makeLink({ id: "link-1", productUrl: productUrl(1) }),
    ]);

    const summary = await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(summary).toMatchObject({ total: 6, success: 1, failed: 0, skipped: 5, status: "ok" });
    expect(summary.skippedByReason).toMatchObject({ searchUrl: 2, urlNotAllowed: 3, platformHalted: 0, timeBudget: 0 });
    expectConsistentSummary(summary);
  });

  it("건너뛴 링크의 결과에는 에러 코드 없이 사유가 남는다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "search-1", productUrl: SEARCH_URL }),
      makeLink({ id: "bad-1", productUrl: "https://evil.test/products/1" }),
    ]);

    const summary = await run(vi.fn());

    expect(summary.results.map((r) => [r.linkId, r.skipReason, r.errorCode])).toEqual([
      ["search-1", "searchUrl", undefined],
      ["bad-1", "urlNotAllowed", undefined],
    ]);
  });

  it("지원하지 않는 플랫폼의 링크는 unsupportedPlatform 사유로 건너뛴다", async () => {
    const result = await crawlLink(makeLink({ platformName: "알리익스프레스" }), vi.fn());

    expect(result.skipReason).toBe("unsupportedPlatform");
    expect(result.errorCode).toBeUndefined();
  });

  it("플랫폼이 3회 연속 실패하면 남은 링크를 platformHalted로 세고, 그 플랫폼을 haltedPlatforms에 담으며 status는 failed다", async () => {
    mockFindMany.mockResolvedValue(
      [1, 2, 3, 4, 5].map((n) => makeLink({ id: `link-${n}`, productUrl: productUrl(n) })),
    );

    const summary = await run(vi.fn().mockRejectedValue(new Error("HTTP 403")));

    expect(summary).toMatchObject({ total: 5, success: 0, failed: 3, skipped: 2, status: "failed" });
    expect(summary.skippedByReason).toMatchObject({ platformHalted: 2, timeBudget: 0 });
    expect(summary.haltedPlatforms).toEqual(["siteA"]);
    expect(summary.stoppedByTimeBudget).toBe(false);
    expectConsistentSummary(summary);
  });

  it("한 플랫폼만 중단되고 다른 플랫폼이 성공하면 status는 partial이다", async () => {
    mockFindMany.mockResolvedValue([
      ...[1, 2, 3, 4].map((n) => makeLink({ id: `a-${n}`, productUrl: productUrl(n) })),
      makeLink({ id: "b-1", productId: "prod-9", platformName: "가게B", productUrl: "https://shop-b.test/products/9" }),
    ]);
    const fetchFn = vi.fn().mockImplementation((url: string) =>
      url.includes("shop-b") ? Promise.resolve(DETAIL_HTML) : Promise.reject(new Error("HTTP 403")),
    );

    const summary = await run(fetchFn);

    expect(summary).toMatchObject({ success: 1, failed: 3, skipped: 1, status: "partial" });
    expect(summary.haltedPlatforms).toEqual(["siteA"]);
    expect(summary.skippedByReason.platformHalted).toBe(1);
    expectConsistentSummary(summary);
  });

  it("마지막 링크에서 연속 실패 임계치에 도달해 건너뛴 링크가 없어도 중단된 플랫폼으로 보고한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "b-1", platformName: "가게B", productUrl: "https://shop-b.test/products/9" }),
      ...[1, 2, 3].map((n) => makeLink({ id: `a-${n}`, productUrl: productUrl(n) })),
    ]);
    const fetchFn = vi.fn().mockImplementation((url: string) =>
      url.includes("shop-b") ? Promise.resolve(DETAIL_HTML) : Promise.reject(new Error("HTTP 403")),
    );

    const summary = await run(fetchFn);

    expect(summary).toMatchObject({ success: 1, failed: 3, skipped: 0, status: "partial" });
    expect(summary.haltedPlatforms).toEqual(["siteA"]);
    expectConsistentSummary(summary);
  });

  it("연속되지 않은 실패는 플랫폼을 중단시키지 않고 status만 partial이 된다", async () => {
    mockFindMany.mockResolvedValue(
      [1, 2, 3].map((n) => makeLink({ id: `link-${n}`, productUrl: productUrl(n) })),
    );
    const fetchFn = vi.fn().mockImplementation((url: string) =>
      url === productUrl(2) ? Promise.reject(new Error("HTTP 500")) : Promise.resolve(DETAIL_HTML),
    );

    const summary = await run(fetchFn);

    expect(summary).toMatchObject({ success: 2, failed: 1, skipped: 0, status: "partial" });
    expect(summary.haltedPlatforms).toEqual([]);
    expectConsistentSummary(summary);
  });

  it("시간 예산을 넘겨 못 돈 링크는 timeBudget으로 세고 stoppedByTimeBudget을 켠다", async () => {
    vi.useFakeTimers();
    mockFindMany.mockResolvedValue([
      makeLink({ id: "search-1", productUrl: SEARCH_URL }),
      ...[1, 2, 3, 4].map((n) => makeLink({ id: `link-${n}`, productUrl: productUrl(n) })),
    ]);

    const summary = await runTimed(slowFetch());

    expect(summary).toMatchObject({ total: 5, success: 2, failed: 0, skipped: 3, status: "ok" });
    expect(summary.skippedByReason).toMatchObject({ searchUrl: 1, timeBudget: 2, platformHalted: 0 });
    expect(summary.stoppedByTimeBudget).toBe(true);
    expect(summary.haltedPlatforms).toEqual([]);
    expectConsistentSummary(summary);
  });

  it("시간 예산 안에 시도한 요청이 모두 실패하면 못 돈 링크가 있어도 status는 failed다", async () => {
    vi.useFakeTimers();
    mockFindMany.mockResolvedValue(
      [1, 2, 3, 4].map((n) => makeLink({ id: `link-${n}`, productUrl: productUrl(n) })),
    );

    const summary = await runTimed(slowFetch([productUrl(1), productUrl(2)]));

    expect(summary).toMatchObject({ success: 0, failed: 2, skipped: 2, status: "failed" });
    expect(summary.skippedByReason.timeBudget).toBe(2);
    expect(summary.stoppedByTimeBudget).toBe(true);
    // 2회 실패는 임계치(3) 미만이라 플랫폼 중단은 아니다
    expect(summary.haltedPlatforms).toEqual([]);
    expectConsistentSummary(summary);
  });

  it("대상 링크가 없으면 status는 empty다", async () => {
    mockFindMany.mockResolvedValue([]);

    const summary = await run(vi.fn());

    expect(summary).toMatchObject({ total: 0, status: "empty", haltedPlatforms: [], stoppedByTimeBudget: false });
    expectConsistentSummary(summary);
  });

  it("전부 요청 없이 건너뛰어 시도한 요청이 없으면 status는 empty다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "search-1", productUrl: SEARCH_URL }),
      makeLink({ id: "bad-1", productUrl: "https://evil.test/products/1" }),
    ]);
    const fetchFn = vi.fn();

    const summary = await run(fetchFn);

    expect(fetchFn).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ total: 2, success: 0, failed: 0, skipped: 2, status: "empty" });
    expectConsistentSummary(summary);
  });

  it("사유가 섞여 있어도 skipped는 사유별 건수의 합과 같다", async () => {
    vi.useFakeTimers();
    mockFindMany.mockResolvedValue([
      makeLink({ id: "search-1", productUrl: SEARCH_URL }),
      makeLink({ id: "bad-1", productUrl: "https://evil.test/products/1" }),
      // siteA: 3회 연속 실패로 중단 → 남은 2건은 platformHalted
      ...[1, 2, 3, 4, 5].map((n) => makeLink({ id: `a-${n}`, productUrl: productUrl(n) })),
      // siteB: 2건만 시간 안에 요청, 남은 2건은 timeBudget
      ...[1, 2, 3, 4].map((n) =>
        makeLink({ id: `b-${n}`, platformName: "가게B", productUrl: `https://shop-b.test/products/${n}` }),
      ),
    ]);
    // siteA는 즉시 실패(시간 소모 없음), siteB는 FETCH_MS 뒤에 성공
    const fetchFn = vi.fn().mockImplementation((url: string) =>
      url.includes("shop-b")
        ? new Promise<string>((resolve) => setTimeout(() => resolve(DETAIL_HTML), FETCH_MS))
        : Promise.reject(new Error("HTTP 403")),
    );

    const summary = await runTimed(fetchFn, { platformDelayMs: 0, timeBudgetMs: FETCH_MS + 1 });

    expect(summary).toMatchObject({ total: 11, success: 2, failed: 3, skipped: 6, status: "partial" });
    expect(summary.skippedByReason).toEqual({
      searchUrl: 1,
      unsupportedPlatform: 0,
      urlNotAllowed: 1,
      platformHalted: 2,
      timeBudget: 2,
    });
    expect(summary.haltedPlatforms).toEqual(["siteA"]);
    expect(summary.stoppedByTimeBudget).toBe(true);
    expectConsistentSummary(summary);
  });
});

// ─── fetchHtml (실제 구현) ───
// 위 테스트는 fetchFn을 교체하지만, 여기서는 전역 fetch만 가짜로 바꿔 fetchHtml의 분기를 실제로 실행한다.

/** crawl.ts의 FETCH_TIMEOUT_MS와 같은 값. 타임아웃이 바뀌면 이 테스트가 실패해 알려준다 */
const EXPECTED_FETCH_TIMEOUT_MS = 10_000;

const mockGlobalFetch = vi.fn();

/** crawl.ts의 MAX_BODY_BYTES와 같은 값 (2MB) */
const EXPECTED_MAX_BODY_BYTES = 2 * 1024 * 1024;

/** Content-Length 없이 chunkBytes씩 chunks번 흘려보내는 응답. pulled에 실제로 내보낸 청크 수를 센다 */
const streamedResponse = (chunkBytes: number, chunks: number, pulled: { count: number }) =>
  new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled.count >= chunks) {
          controller.close();
          return;
        }
        pulled.count += 1;
        controller.enqueue(new Uint8Array(chunkBytes).fill(0x20));
      },
    }),
    { status: 200 },
  );

/** 응답하지 않다가, 요청이 abort되면 실제 fetch처럼 AbortError로 거부되는 fetch */
const hangingFetch = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("This operation was aborted", "AbortError")),
    );
  });

describe("fetchHtml", () => {
  beforeEach(() => {
    mockGlobalFetch.mockReset();
    vi.stubGlobal("fetch", mockGlobalFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("200 응답이면 본문을 반환하고, 그 가격으로 링크를 갱신한다", async () => {
    mockGlobalFetch.mockResolvedValue(new Response(DETAIL_HTML, { status: 200 }));
    const link = makeLink();

    const result = await crawlLink(link);

    expect(mockGlobalFetch).toHaveBeenCalledWith(
      link.productUrl,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(result).toMatchObject({ success: true, newPrice: 45000 });
    expect(mockLinkUpdate).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: expect.objectContaining({ price: 45000 }),
    });
  });

  it("리다이렉트를 자동으로 따라가지 않도록 요청한다", async () => {
    mockGlobalFetch.mockResolvedValue(new Response(DETAIL_HTML, { status: 200 }));

    await fetchHtml(productUrl(1));

    expect(mockGlobalFetch).toHaveBeenCalledWith(
      productUrl(1),
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it.each([
    ["다른 호스트", "https://evil.test/steal"],
    ["내부 IP", "http://169.254.169.254/latest/meta-data/"],
    ["같은 호스트", "https://shop-a.test/products/999"],
    ["상대 경로", "/products/999"],
  ])("3xx 응답(%s로 이동)은 두 번째 요청 없이 실패로 처리한다", async (_label, location) => {
    // 이동한 곳에 파싱 가능한 가격이 있어도 따라가지 않는다
    mockGlobalFetch.mockImplementation(async (url: string) =>
      url === productUrl(1)
        ? new Response(null, { status: 302, headers: { location } })
        : new Response(DETAIL_HTML, { status: 200 }),
    );

    const result = await crawlLink(makeLink({ productUrl: productUrl(1) }));

    expect(mockGlobalFetch).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPER_TARGET_UNREACHABLE");
    expect(result.error).toContain("HTTP 302");
    expect(result.error).toContain("리다이렉트");
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it("Content-Length가 상한을 넘으면 본문을 읽지 않고 실패한다", async () => {
    const pulled = { count: 0 };
    const res = streamedResponse(1024, 10, pulled);
    res.headers.set("content-length", String(EXPECTED_MAX_BODY_BYTES + 1));
    mockGlobalFetch.mockResolvedValue(res);

    const result = await crawlLink(makeLink());

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPER_TARGET_UNREACHABLE");
    expect(result.error).toContain("상한");
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it("Content-Length가 없어도 읽은 크기가 상한을 넘으면 읽기를 멈추고 실패한다", async () => {
    const chunkBytes = 256 * 1024;
    const totalChunks = 100; // 25MB — 끝까지 읽으면 안 된다
    const pulled = { count: 0 };
    mockGlobalFetch.mockResolvedValue(streamedResponse(chunkBytes, totalChunks, pulled));

    await expect(fetchHtml(productUrl(1))).rejects.toThrow("상한");

    // 상한(2MB = 8청크)을 넘긴 직후에 멈춘다 (스트림 내부 버퍼만큼의 여유는 허용)
    expect(pulled.count).toBeLessThan(totalChunks / 2);
  });

  it("Content-Length가 실제보다 작게 와도 읽은 크기로 상한을 적용한다", async () => {
    const pulled = { count: 0 };
    const res = streamedResponse(256 * 1024, 100, pulled);
    res.headers.set("content-length", "100");
    mockGlobalFetch.mockResolvedValue(res);

    await expect(fetchHtml(productUrl(1))).rejects.toThrow("상한");
  });

  it("상한 이하의 본문은 여러 청크로 나뉘어 와도 그대로 이어 붙여 반환한다", async () => {
    // 한글 한 글자(3바이트)가 청크 경계에서 잘려도 깨지지 않아야 한다
    const bytes = new TextEncoder().encode("가격 45000원");
    const res = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes.slice(0, 2));
          controller.enqueue(bytes.slice(2));
          controller.close();
        },
      }),
      { status: 200 },
    );
    mockGlobalFetch.mockResolvedValue(res);

    await expect(fetchHtml(productUrl(1))).resolves.toBe("가격 45000원");
  });

  it("본문을 읽는 도중 타임아웃이 되면 요청을 중단하고 실패로 처리한다", async () => {
    vi.useFakeTimers();
    // 헤더는 바로 오지만 본문이 끝나지 않는 응답. abort되면 실제 fetch처럼 본문 스트림이 에러로 끝난다
    mockGlobalFetch.mockImplementation(
      async (_url: string, init?: RequestInit) =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              init?.signal?.addEventListener("abort", () =>
                controller.error(new DOMException("This operation was aborted", "AbortError")),
              );
            },
          }),
          { status: 200 },
        ),
    );

    const pending = crawlLink(makeLink());
    await vi.advanceTimersByTimeAsync(EXPECTED_FETCH_TIMEOUT_MS);
    const result = await pending;

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPER_TARGET_UNREACHABLE");
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it.each([403, 429])("HTTP %i이면 차단으로 보고 실패하며 저장된 가격을 바꾸지 않는다", async (status) => {
    // 본문에 파싱 가능한 가격이 있어도 읽지 않아야 한다
    mockGlobalFetch.mockResolvedValue(new Response(DETAIL_HTML, { status }));

    const result = await crawlLink(makeLink({ price: 50000 }));

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPER_TARGET_UNREACHABLE");
    expect(result.error).toContain(`HTTP ${status}`);
    expect(result.error).toContain("차단");
    expect(result.oldPrice).toBe(50000);
    expect(result.newPrice).toBeNull();
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it("HTTP 500이면 상태 코드를 담아 실패하고, 차단으로 표시하지는 않는다", async () => {
    mockGlobalFetch.mockResolvedValue(
      new Response(DETAIL_HTML, { status: 500, statusText: "Internal Server Error" }),
    );

    const result = await crawlLink(makeLink());

    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPER_TARGET_UNREACHABLE");
    expect(result.error).toContain("HTTP 500 Internal Server Error");
    expect(result.error).not.toContain("차단");
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it("오류 응답이면 fetchHtml 자체가 예외를 던진다", async () => {
    mockGlobalFetch.mockResolvedValue(new Response("", { status: 404, statusText: "Not Found" }));

    await expect(fetchHtml(productUrl(1))).rejects.toThrow("HTTP 404 Not Found");
  });

  it("응답이 오지 않으면 타임아웃 시점에 요청을 중단하고 실패로 처리한다", async () => {
    vi.useFakeTimers();
    mockGlobalFetch.mockImplementation(hangingFetch);
    let settled = false;

    const pending = crawlLink(makeLink()).finally(() => {
      settled = true;
    });

    // 타임아웃 직전까지는 요청이 살아 있다
    await vi.advanceTimersByTimeAsync(EXPECTED_FETCH_TIMEOUT_MS - 1);
    const signal = (mockGlobalFetch.mock.calls[0][1] as RequestInit).signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const result = await pending;

    expect(signal.aborted).toBe(true);
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPER_TARGET_UNREACHABLE");
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });

  it("타임아웃된 요청은 배치 요약에서 failed로 집계된다", async () => {
    vi.useFakeTimers();
    mockFindMany.mockResolvedValue([makeLink({ id: "link-1" })]);
    mockGlobalFetch.mockImplementation(hangingFetch);

    const pending = crawlAll({ platformDelayMs: 0 });
    await vi.advanceTimersByTimeAsync(EXPECTED_FETCH_TIMEOUT_MS);
    const summary = await pending;

    expect(summary).toMatchObject({ total: 1, success: 0, failed: 1, skipped: 0 });
    expect(mockQueryRaw).not.toHaveBeenCalled();
  });

  it("응답이 제때 오면 타임아웃 타이머를 정리해 이후에 요청을 중단하지 않는다", async () => {
    vi.useFakeTimers();
    mockGlobalFetch.mockResolvedValue(new Response(DETAIL_HTML, { status: 200 }));

    await expect(fetchHtml(productUrl(1))).resolves.toBe(DETAIL_HTML);

    const signal = (mockGlobalFetch.mock.calls[0][1] as RequestInit).signal as AbortSignal;
    await vi.advanceTimersByTimeAsync(EXPECTED_FETCH_TIMEOUT_MS * 2);
    expect(signal.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("차단 응답(403)이 3회 연속이면 그 플랫폼의 남은 링크는 요청하지 않는다", async () => {
    mockFindMany.mockResolvedValue(
      [1, 2, 3, 4, 5].map((n) => makeLink({ id: `link-${n}`, productUrl: productUrl(n) })),
    );
    mockGlobalFetch.mockImplementation(async () => new Response("", { status: 403 }));

    const summary = await crawlAll({ platformDelayMs: 0 });

    expect(mockGlobalFetch).toHaveBeenCalledTimes(3);
    expect(summary).toMatchObject({ total: 5, success: 0, failed: 3, skipped: 2 });
    expect(mockLinkUpdate).not.toHaveBeenCalled();
  });
});
