import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Cache mock ──
const mockInvalidateCache = vi.fn();
vi.mock("@/lib/cache", () => ({
  invalidateCache: (...args: unknown[]) => mockInvalidateCache(...args),
}));

// ── products mock ──
const mockSyncRepresentativePrice = vi.fn();
vi.mock("@/lib/data/products", () => ({
  syncRepresentativePriceDetailed: (...args: unknown[]) => mockSyncRepresentativePrice(...args),
}));

/** 동기화 결과 (기본: 대표가격 변경 없음) */
const synced = (styleId: string, priceChanged = false) => ({ styleId, priceChanged });

import {
  invalidateCategory,
  invalidateProduct,
  invalidateSearch,
  invalidateStyle,
  refreshProductsPricing,
} from "./cacheInvalidation";

/** 호출된 패턴 목록 (정렬) */
const invalidatedPatterns = (): string[] =>
  mockInvalidateCache.mock.calls.map(([pattern]) => String(pattern)).sort();

beforeEach(() => {
  vi.clearAllMocks();
  mockInvalidateCache.mockResolvedValue(undefined);
  mockSyncRepresentativePrice.mockResolvedValue(synced("style-1"));
});

describe("invalidateSearch", () => {
  it("검색 캐시 전체를 무효화한다", async () => {
    await invalidateSearch();

    expect(invalidatedPatterns()).toEqual(["search:*"]);
  });
});

describe("invalidateCategory", () => {
  it("카테고리 목록과 해당 카테고리 단건을 무효화한다", async () => {
    await invalidateCategory("cat-1");

    expect(invalidatedPatterns()).toEqual(["categories:*", "category:cat-1"]);
  });
});

describe("invalidateStyle", () => {
  it("스타일 목록, 해당 스타일 상세·상품 목록, 검색을 무효화한다", async () => {
    await invalidateStyle("style-1");

    expect(invalidatedPatterns()).toEqual(["search:*", "style:style-1*", "styles:list*"]);
  });

  it("속한 상품 id를 넘기면 그 상품들의 상세 캐시도 무효화한다", async () => {
    await invalidateStyle("style-1", ["prod-1", "prod-2"]);

    expect(invalidatedPatterns()).toEqual([
      "product:prod-1*",
      "product:prod-2*",
      "search:*",
      "style:style-1*",
      "styles:list*",
    ]);
  });
});

describe("invalidateProduct", () => {
  it("상품 상세·구매처, 부모 스타일의 상품 목록, 검색을 무효화한다", async () => {
    await invalidateProduct("prod-1", "style-1");

    expect(invalidatedPatterns()).toEqual([
      "product:prod-1*",
      "search:*",
      "style:style-1:products*",
    ]);
  });
});

describe("refreshProductsPricing", () => {
  it("스타일 목록은 스타일당 한 번, 검색은 전체에서 한 번만 무효화한다", async () => {
    mockSyncRepresentativePrice
      .mockResolvedValueOnce(synced("style-1"))
      .mockResolvedValueOnce(synced("style-1"))
      .mockResolvedValueOnce(synced("style-2"));

    const failures = await refreshProductsPricing(["prod-1", "prod-2", "prod-3"]);

    expect(failures).toEqual([]);
    expect(invalidatedPatterns()).toEqual([
      "product:prod-1*",
      "product:prod-2*",
      "product:prod-3*",
      "search:*",
      "style:style-1:products*",
      "style:style-2:products*",
    ]);
  });

  it("한 상품이 실패해도 나머지를 처리하고 실패 목록을 반환한다", async () => {
    mockSyncRepresentativePrice
      .mockRejectedValueOnce(new Error("DB 오류"))
      .mockResolvedValueOnce(synced("style-2"));

    const failures = await refreshProductsPricing(new Set(["prod-1", "prod-2"]));

    expect(failures).toEqual([{ productId: "prod-1", error: "DB 오류" }]);
    expect(invalidatedPatterns()).toEqual([
      "product:prod-2*",
      "search:*",
      "style:style-2:products*",
    ]);
  });

  it("구매처가 바뀐 상품 집합을 넘기면 그 상품과 대표가격이 바뀐 상품만 무효화하고, 동기화는 전부 한다", async () => {
    mockSyncRepresentativePrice
      .mockResolvedValueOnce(synced("style-1"))
      .mockResolvedValueOnce(synced("style-2", true))
      .mockResolvedValueOnce(synced("style-3"));

    const failures = await refreshProductsPricing(
      ["prod-1", "prod-2", "prod-3"],
      new Set(["prod-1"]),
    );

    expect(failures).toEqual([]);
    expect(mockSyncRepresentativePrice.mock.calls.map(([id]) => id)).toEqual([
      "prod-1",
      "prod-2",
      "prod-3",
    ]);
    // prod-1: 구매처 변경, prod-2: 대표가격만 변경(이전 실행에서 어긋난 상품), prod-3: 변경 없음
    expect(invalidatedPatterns()).toEqual([
      "product:prod-1*",
      "product:prod-2*",
      "search:*",
      "style:style-1:products*",
      "style:style-2:products*",
    ]);
  });

  it("구매처도 대표가격도 바뀌지 않았으면 동기화만 하고 아무것도 무효화하지 않는다", async () => {
    const failures = await refreshProductsPricing(["prod-1", "prod-2"], new Set());

    expect(failures).toEqual([]);
    expect(mockSyncRepresentativePrice).toHaveBeenCalledTimes(2);
    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });

  it("대상이 없거나 전부 실패하면 아무것도 무효화하지 않는다", async () => {
    await refreshProductsPricing([]);
    mockSyncRepresentativePrice.mockRejectedValue(new Error("DB 오류"));
    await refreshProductsPricing(["prod-1"]);

    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });
});
