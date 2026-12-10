import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Prisma mock ──
const mockFindMany = vi.fn();
const mockFindFirst = vi.fn();
const mockLinkUpdate = vi.fn();
const mockUpdateMany = vi.fn();
const mockProductUpdate = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    purchaseLink: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
      findFirst: (...args: unknown[]) => mockFindFirst(...args),
      update: (...args: unknown[]) => mockLinkUpdate(...args),
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
    },
    similarProduct: {
      update: (...args: unknown[]) => mockProductUpdate(...args),
    },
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
// siteA는 표기가 두 가지("가게a", "shop-a")이고 siteB는 별도 사이트다.
const fakeScraper = (platform: string) => ({
  platform,
  parseProductDetail: (html: string) => {
    const match = /^(\d+)\|(in|out)$/.exec(html.trim());
    if (!match) return null;
    return { price: Number(match[1]), inStock: match[2] === "in" };
  },
});
const scrapers: Record<string, ReturnType<typeof fakeScraper>> = {
  "가게a": fakeScraper("siteA"),
  "shop-a": fakeScraper("siteA"),
  "가게b": fakeScraper("siteB"),
};
vi.mock("./registry", () => ({
  getScraperByPlatform: (name: string) => scrapers[name.trim().toLowerCase()] ?? null,
  getSupportedPlatforms: () => Object.keys(scrapers),
}));

import { syncRepresentativePrice } from "@/lib/data/products";
import { crawlLink, crawlAll } from "./crawl";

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

beforeEach(() => {
  vi.clearAllMocks();
  mockLinkUpdate.mockResolvedValue({});
  mockUpdateMany.mockResolvedValue({ count: 0 });
  mockFindFirst.mockResolvedValue({ price: 45000 });
  mockProductUpdate.mockResolvedValue({ styleId: "style-1" });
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

// ─── syncRepresentativePrice ───

describe("syncRepresentativePrice", () => {
  it("재고 있는 링크의 최저가로 갱신하고 스타일 id를 반환한다", async () => {
    mockFindFirst.mockResolvedValue({ price: 35000 });

    const styleId = await syncRepresentativePrice("prod-1");

    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productId: "prod-1", inStock: true },
        orderBy: { price: "asc" },
      }),
    );
    expect(mockProductUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "prod-1" },
        data: { representativePrice: 35000 },
      }),
    );
    expect(styleId).toBe("style-1");
  });

  it("재고 있는 링크가 없으면 representativePrice를 0으로 설정한다", async () => {
    mockFindFirst.mockResolvedValue(null);

    await syncRepresentativePrice("prod-1");

    expect(mockProductUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { representativePrice: 0 } }),
    );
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

  it("결과와 무관하게 배치 전체의 시도 시각을 기록한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1" }),
      makeLink({ id: "link-2", productUrl: "https://shop-a.test/search/goods?keyword=a" }),
    ]);

    await run(vi.fn().mockRejectedValue(new Error("HTTP 403")));

    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["link-1", "link-2"] } },
      data: { lastAttemptedAt: expect.any(Date) },
    });
  });

  it("가격 변경 시 대표가격을 갱신하고 해당 상품·스타일 상품 목록·검색 캐시를 무효화한다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", price: 50000 }),
    ]);

    await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(mockProductUpdate).toHaveBeenCalledTimes(1);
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

    expect(mockProductUpdate).toHaveBeenCalledTimes(1);
  });

  it("변경이 없으면 대표가격 갱신과 캐시 무효화를 하지 않는다", async () => {
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", price: 45000 }),
    ]);

    await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(mockProductUpdate).not.toHaveBeenCalled();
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
    mockFindMany.mockResolvedValue([
      makeLink({ id: "link-1", productId: "prod-1", productUrl: "https://shop-a.test/products/1" }),
      makeLink({ id: "link-2", productId: "prod-2", productUrl: "https://shop-a.test/products/2" }),
    ]);
    // 첫 요청이 예산(20ms)보다 오래 걸린다
    const fetchFn = vi.fn().mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(DETAIL_HTML), 40)),
    );

    const summary = await run(fetchFn, { timeBudgetMs: 20 });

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
    mockProductUpdate.mockRejectedValueOnce(new Error("DB 오류"));

    const summary = await run(vi.fn().mockResolvedValue(DETAIL_HTML));

    expect(summary.success).toBe(2);
    expect(mockInvalidateCache).not.toHaveBeenCalledWith("product:prod-1*");
    expect(mockInvalidateCache).toHaveBeenCalledWith("product:prod-2*");
  });
});
