import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Prisma } from "@prisma/client";

// ── Prisma mock ──
const mockQueryRaw = vi.fn();
const mockTransaction = vi.fn();
/** prisma.$transaction 콜백이 받는 트랜잭션 클라이언트의 $queryRaw */
const mockTxQueryRaw = vi.fn();
const mockFindFirst = vi.fn();
const mockProductUpdate = vi.fn();
const mockProductFindUnique = vi.fn();
const mockLinkFindMany = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
    $transaction: (...args: unknown[]) => mockTransaction(...args),
    purchaseLink: {
      findFirst: (...args: unknown[]) => mockFindFirst(...args),
      findMany: (...args: unknown[]) => mockLinkFindMany(...args),
    },
    similarProduct: {
      update: (...args: unknown[]) => mockProductUpdate(...args),
      findUnique: (...args: unknown[]) => mockProductFindUnique(...args),
    },
  },
}));

// ── Cache mock ──
// 실제 cache 모듈을 Redis 없이(redis = null) 쓴다. withCache는 fetcher를 그대로 실행하고
// 결과를 JSON 직렬화하므로(캐시 미스 경로) 날짜가 ISO 문자열로 바뀌는 계약까지 검증된다.
// 키와 TTL은 호출 인자로 확인한다.
const mockWithCacheCall = vi.fn();
vi.mock("@/lib/redis", () => ({ redis: null }));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));
vi.mock("@/lib/cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cache")>();
  return {
    ...actual,
    withCache: <T>(key: string, ttl: number, fetcher: () => Promise<T>) => {
      mockWithCacheCall(key, ttl);
      return actual.withCache(key, ttl, fetcher);
    },
  };
});

import {
  getProductById,
  getProductLinks,
  syncRepresentativePrice,
  syncRepresentativePriceDetailed,
} from "./products";

/** 태그드 템플릿 호출에서 SQL 본문(공백 정리)과 바인딩 값을 꺼낸다 */
const statementOf = (mock: ReturnType<typeof vi.fn>, callIndex = 0) => {
  const [strings, ...values] = mock.mock.calls[callIndex] as [TemplateStringsArray, ...unknown[]];
  return {
    sql: strings.join("?").replace(/\s+/g, " ").trim(),
    values,
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  mockQueryRaw.mockResolvedValue([{ styleId: "style-1" }]);
  // 트랜잭션 콜백에는 루트 클라이언트와 구분되는 전용 클라이언트를 넘긴다
  mockTransaction.mockImplementation((fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
    fn({ $queryRaw: mockTxQueryRaw } as unknown as Prisma.TransactionClient),
  );
  mockTxQueryRaw.mockResolvedValue([{ styleId: "style-1" }]);
});

describe("syncRepresentativePriceDetailed", () => {
  it("갱신 전 대표가격과 갱신 후 값이 다르면 priceChanged가 true다", async () => {
    mockTxQueryRaw
      .mockResolvedValueOnce([{ previousPrice: 189000 }])
      .mockResolvedValueOnce([{ styleId: "style-1", price: 179000 }]);

    const result = await syncRepresentativePriceDetailed("prod-1");

    expect(result).toEqual({ styleId: "style-1", priceChanged: true });
    expect(mockTransaction).toHaveBeenCalledTimes(1);
  });

  it("갱신 전후 대표가격이 같으면 priceChanged가 false다", async () => {
    mockTxQueryRaw
      .mockResolvedValueOnce([{ previousPrice: 179000 }])
      .mockResolvedValueOnce([{ styleId: "style-1", price: 179000 }]);

    const result = await syncRepresentativePriceDetailed("prod-1");

    expect(result).toEqual({ styleId: "style-1", priceChanged: false });
  });

  it("재고 있는 구매처가 모두 사라져 0이 되는 것도 변경으로 본다", async () => {
    mockTxQueryRaw
      .mockResolvedValueOnce([{ previousPrice: 179000 }])
      .mockResolvedValueOnce([{ styleId: "style-1", price: 0 }]);

    const result = await syncRepresentativePriceDetailed("prod-1");

    expect(result.priceChanged).toBe(true);
  });

  it("트랜잭션 클라이언트를 넘기면 새 트랜잭션을 열지 않는다", async () => {
    const txQueryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ previousPrice: 1000 }])
      .mockResolvedValueOnce([{ styleId: "style-tx", price: 2000 }]);
    const tx = { $queryRaw: txQueryRaw } as unknown as Prisma.TransactionClient;

    const result = await syncRepresentativePriceDetailed("prod-1", tx);

    expect(result).toEqual({ styleId: "style-tx", priceChanged: true });
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("syncRepresentativePrice", () => {
  it("클라이언트를 생략하면 자체 트랜잭션 안에서 잠금과 갱신을 실행하고 스타일 id를 반환한다", async () => {
    const styleId = await syncRepresentativePrice("prod-1");

    expect(styleId).toBe("style-1");
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    // 두 문장 모두 트랜잭션 클라이언트로 실행한다 (루트 클라이언트로는 잠금이 유지되지 않는다)
    expect(mockTxQueryRaw).toHaveBeenCalledTimes(2);
    expect(mockQueryRaw).not.toHaveBeenCalled();
    // 최저가를 앱으로 읽어와 다시 쓰는 방식은 쓰지 않는다
    expect(mockFindFirst).not.toHaveBeenCalled();
    expect(mockProductUpdate).not.toHaveBeenCalled();
  });

  it("상품 행을 먼저 잠근 뒤 재고 있는 구매처의 최저가로 갱신하고, 상품 id는 바인딩 값으로만 넘긴다", async () => {
    await syncRepresentativePrice("prod-1");

    const lock = statementOf(mockTxQueryRaw, 0);
    expect(lock.sql).toBe(
      'SELECT "representative_price" AS "previousPrice" FROM "similar_products" WHERE "id" = ? FOR UPDATE',
    );
    expect(lock.values).toEqual(["prod-1"]);
    expect(lock.sql).not.toContain("prod-1");

    const { sql, values } = statementOf(mockTxQueryRaw, 1);
    expect(sql).toBe(
      'UPDATE "similar_products" SET "representative_price" = COALESCE( ' +
        '( SELECT MIN("price") FROM "purchase_links" WHERE "product_id" = ? AND "in_stock" ), 0 ) ' +
        'WHERE "id" = ? RETURNING "style_id" AS "styleId", "representative_price" AS "price"',
    );
    expect(values).toEqual(["prod-1", "prod-1"]);
    expect(sql).not.toContain("prod-1");
  });

  it("재고 있는 구매처가 없으면 갱신 문장의 COALESCE로 0이 되고 스타일 id는 그대로 반환한다", async () => {
    // 재고 있는 링크가 없어도 상품 행은 갱신되어 RETURNING으로 돌아온다
    mockTxQueryRaw
      .mockResolvedValueOnce([{ id: "prod-empty" }])
      .mockResolvedValueOnce([{ styleId: "style-7" }]);

    const styleId = await syncRepresentativePrice("prod-empty");

    expect(styleId).toBe("style-7");
    expect(mockTxQueryRaw).toHaveBeenCalledTimes(2);
    expect(statementOf(mockTxQueryRaw, 1).sql).toMatch(/COALESCE\(.*MIN\("price"\).*"in_stock" \), 0 \)/);
  });

  it("트랜잭션 클라이언트를 넘기면 새 트랜잭션을 열지 않고 그 클라이언트로 잠금·갱신 순서로 실행한다", async () => {
    const txQueryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ id: "prod-1" }])
      .mockResolvedValueOnce([{ styleId: "style-tx" }]);
    const tx = { $queryRaw: txQueryRaw } as unknown as Prisma.TransactionClient;

    const styleId = await syncRepresentativePrice("prod-1", tx);

    expect(styleId).toBe("style-tx");
    expect(txQueryRaw).toHaveBeenCalledTimes(2);
    expect(statementOf(txQueryRaw, 0).sql).toMatch(/^SELECT "representative_price" AS "previousPrice" FROM "similar_products" .* FOR UPDATE$/);
    expect(statementOf(txQueryRaw, 0).values).toEqual(["prod-1"]);
    expect(statementOf(txQueryRaw, 1).sql).toMatch(/^UPDATE "similar_products" /);
    expect(statementOf(txQueryRaw, 1).values).toEqual(["prod-1", "prod-1"]);
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockTxQueryRaw).not.toHaveBeenCalled();
    expect(mockQueryRaw).not.toHaveBeenCalled();
  });

  it("상품이 없으면 잠금과 갱신 모두 행을 돌려주지 않아 에러를 던진다", async () => {
    mockTxQueryRaw.mockResolvedValue([]);

    await expect(syncRepresentativePrice("없는-상품")).rejects.toThrow("없는-상품");
    expect(mockTxQueryRaw).toHaveBeenCalledTimes(2);
  });
});

describe("getProductById", () => {
  it("id로 단건을 조회하고 상품별 캐시 키와 상세 TTL을 쓴다", async () => {
    mockProductFindUnique.mockResolvedValue(null);

    await getProductById("prod-1");

    expect(mockProductFindUnique).toHaveBeenCalledTimes(1);
    expect(mockProductFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "prod-1" } }),
    );
    expect(mockWithCacheCall).toHaveBeenCalledWith("product:prod-1", 600);
  });

  it("없는 상품이면 null을 반환한다", async () => {
    mockProductFindUnique.mockResolvedValue(null);

    await expect(getProductById("없는-상품")).resolves.toBeNull();
  });

  it("날짜 필드는 Date가 아니라 ISO 문자열로 돌려준다", async () => {
    mockProductFindUnique.mockResolvedValue({
      id: "prod-1",
      styleId: "style-1",
      brandName: "ZARA",
      productName: "오버사이즈 코트",
      productImageUrl: "https://placehold.co/400",
      representativePrice: 89000,
      similarityScore: 0.92,
      createdAt: new Date("2026-01-02T03:04:05.678Z"),
      style: { id: "style-1", celebName: "아이유", imageUrl: "https://placehold.co/1", categoryId: "cat-1" },
    });

    const product = await getProductById("prod-1");

    expect(product?.createdAt).toBe("2026-01-02T03:04:05.678Z");
    expect(product?.style).toEqual({
      id: "style-1",
      celebName: "아이유",
      imageUrl: "https://placehold.co/1",
      categoryId: "cat-1",
    });
  });

  it("목록·상세 화면이 쓰는 필드와 스타일 요약만 select한다", async () => {
    mockProductFindUnique.mockResolvedValue(null);

    await getProductById("prod-1");

    const { select } = mockProductFindUnique.mock.calls[0][0] as {
      select: Record<string, unknown>;
    };
    expect(Object.keys(select).sort()).toEqual([
      "brandName",
      "createdAt",
      "id",
      "productImageUrl",
      "productName",
      "representativePrice",
      "similarityScore",
      "style",
      "styleId",
    ]);
    expect(select.style).toEqual({
      select: { id: true, celebName: true, imageUrl: true, categoryId: true },
    });
  });
});

describe("getProductLinks", () => {
  const NOW = new Date("2026-12-10T12:00:00.000Z");
  const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

  /** 기준 시각에서 ageMs만큼 전에 확인된 링크 (DB 행처럼 lastCheckedAt은 Date) */
  const makeLink = (id: string, ageMs: number) => ({
    id,
    productId: "prod-1",
    platformName: "W컨셉",
    platformLogoUrl: null,
    price: 89000,
    currency: "KRW",
    productUrl: `https://example.com/${id}`,
    inStock: true,
    lastCheckedAt: new Date(NOW.getTime() - ageMs),
  });

  const lastCacheKey = (): string => {
    const call = mockWithCacheCall.mock.calls.at(-1);
    if (!call) throw new Error("withCache가 호출되지 않았다");
    return call[0] as string;
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    mockLinkFindMany.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("스테일 판정 (6시간)", () => {
    it("가장 오래된 확인 시각이 정확히 6시간 전이면 스테일이 아니다", async () => {
      mockLinkFindMany.mockResolvedValue([makeLink("link-1", SIX_HOURS_MS)]);

      const result = await getProductLinks("prod-1");

      expect(result.stale).toBe(false);
      expect(result.oldestCheckedAt).toBe("2026-12-10T06:00:00.000Z");
    });

    it("6시간에서 1ms만 더 지나도 스테일이다", async () => {
      mockLinkFindMany.mockResolvedValue([makeLink("link-1", SIX_HOURS_MS + 1)]);

      const result = await getProductLinks("prod-1");

      expect(result.stale).toBe(true);
      expect(result.oldestCheckedAt).toBe("2026-12-10T05:59:59.999Z");
    });

    it("6시간에서 1ms 모자라면 스테일이 아니다", async () => {
      mockLinkFindMany.mockResolvedValue([makeLink("link-1", SIX_HOURS_MS - 1)]);

      const result = await getProductLinks("prod-1");

      expect(result.stale).toBe(false);
    });

    it("최신 링크 사이에 오래된 링크가 하나라도 있으면 스테일이고 oldestCheckedAt은 그 링크의 시각이다", async () => {
      mockLinkFindMany.mockResolvedValue([
        makeLink("fresh-1", 60_000),
        makeLink("old", 7 * 60 * 60 * 1000),
        makeLink("fresh-2", 0),
      ]);

      const result = await getProductLinks("prod-1");

      expect(result.stale).toBe(true);
      expect(result.oldestCheckedAt).toBe("2026-12-10T05:00:00.000Z");
      // 정렬 순서는 DB가 준 그대로 유지한다
      expect(result.links.map((link) => link.id)).toEqual(["fresh-1", "old", "fresh-2"]);
    });

    it("모든 링크가 방금 확인됐으면 스테일이 아니고 oldestCheckedAt은 가장 이른 시각이다", async () => {
      mockLinkFindMany.mockResolvedValue([makeLink("a", 1000), makeLink("b", 3000), makeLink("c", 2000)]);

      const result = await getProductLinks("prod-1");

      expect(result.stale).toBe(false);
      expect(result.oldestCheckedAt).toBe("2026-12-10T11:59:57.000Z");
    });

    it("링크가 없으면 빈 목록, 스테일 아님, oldestCheckedAt null을 반환한다", async () => {
      mockLinkFindMany.mockResolvedValue([]);

      await expect(getProductLinks("prod-1")).resolves.toEqual({
        links: [],
        stale: false,
        oldestCheckedAt: null,
      });
    });

    it("링크의 lastCheckedAt은 ISO 문자열로 돌려준다", async () => {
      mockLinkFindMany.mockResolvedValue([makeLink("link-1", 1000)]);

      const result = await getProductLinks("prod-1");

      expect(result.links[0].lastCheckedAt).toBe("2026-12-10T11:59:59.000Z");
    });
  });

  describe("조회 조건과 정렬", () => {
    it("해당 상품의 링크만 조회한다", async () => {
      await getProductLinks("prod-9");

      expect(mockLinkFindMany).toHaveBeenCalledTimes(1);
      expect(mockLinkFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { productId: "prod-9" } }),
      );
    });

    it("sort=price면 재고 있는 링크를 먼저, 그 안에서 가격 오름차순으로 조회한다", async () => {
      await getProductLinks("prod-1", "price");

      expect(mockLinkFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ inStock: "desc" }, { price: "asc" }] }),
      );
    });

    it("sort를 생략하면 재고 있는 링크를 먼저, 그 안에서 최근 확인순으로 조회한다", async () => {
      await getProductLinks("prod-1");

      expect(mockLinkFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ inStock: "desc" }, { lastCheckedAt: "desc" }] }),
      );
    });
  });

  describe("캐시 키", () => {
    it("정렬별로 다른 키를 쓰고 가격 TTL을 적용한다", async () => {
      await getProductLinks("prod-1", "price");
      const priceKey = lastCacheKey();
      await getProductLinks("prod-1", "recent");
      const recentKey = lastCacheKey();

      expect(priceKey).toBe("product:prod-1:links:sort=price");
      expect(recentKey).toBe("product:prod-1:links:sort=recent");
      expect(mockWithCacheCall).toHaveBeenLastCalledWith(recentKey, 180);
    });

    it("sort를 생략한 요청은 recent와 같은 키를 쓴다", async () => {
      await getProductLinks("prod-1");

      expect(lastCacheKey()).toBe("product:prod-1:links:sort=recent");
    });

    it("상품이 다르면 키가 다르다", async () => {
      await getProductLinks("prod-1");
      const first = lastCacheKey();
      await getProductLinks("prod-2");

      expect(lastCacheKey()).not.toBe(first);
    });
  });
});
