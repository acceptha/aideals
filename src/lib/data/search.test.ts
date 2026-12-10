// src/lib/data/search.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Prisma mock ──
const mockStyleFindMany = vi.fn();
const mockProductFindMany = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    celebStyle: {
      findMany: (...args: unknown[]) => mockStyleFindMany(...args),
    },
    similarProduct: {
      findMany: (...args: unknown[]) => mockProductFindMany(...args),
    },
  },
}));

// ── Cache mock ──
// 실제 cache 모듈을 Redis 없이(redis = null) 쓴다. withCache는 fetcher를 그대로 실행한다(캐시 미스 경로).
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

import { searchAll } from "./search";

interface FindManyArgs {
  where: Record<string, unknown>;
  orderBy: unknown;
  take: number;
  select: Record<string, unknown>;
}

const lastArgs = (mock: ReturnType<typeof vi.fn>): FindManyArgs => {
  const call = mock.mock.calls.at(-1);
  if (!call) throw new Error("findMany가 호출되지 않았다");
  return call[0] as FindManyArgs;
};

const lastCacheKey = (): string => {
  const call = mockWithCacheCall.mock.calls.at(-1);
  if (!call) throw new Error("withCache가 호출되지 않았다");
  return call[0] as string;
};

const celebRow = { id: "style-1", celebName: "아이유", imageUrl: "https://placehold.co/1", categoryId: "cat-1" };
const productRow = {
  id: "prod-1",
  brandName: "ZARA",
  productName: "오버사이즈 코트",
  productImageUrl: "https://placehold.co/2",
  representativePrice: 89000,
};

describe("searchAll", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStyleFindMany.mockResolvedValue([]);
    mockProductFindMany.mockResolvedValue([]);
  });

  describe("검색 대상", () => {
    it("type이 없으면 셀럽과 상품(브랜드명 또는 상품명)을 모두 조회해 각각의 키로 돌려준다", async () => {
      mockStyleFindMany.mockResolvedValue([celebRow]);
      mockProductFindMany.mockResolvedValue([productRow]);

      const result = await searchAll("코트");

      expect(result).toEqual({ celebStyles: [celebRow], products: [productRow] });
      expect(mockStyleFindMany).toHaveBeenCalledTimes(1);
      expect(mockProductFindMany).toHaveBeenCalledTimes(1);
      expect(lastArgs(mockProductFindMany).where.OR).toEqual([
        { brandName: { contains: "코트", mode: "insensitive" } },
        { productName: { contains: "코트", mode: "insensitive" } },
      ]);
    });

    it("type=celeb이면 상품을 조회하지 않고 products는 빈 배열이다", async () => {
      mockStyleFindMany.mockResolvedValue([celebRow]);

      const result = await searchAll("아이유", "celeb");

      expect(mockStyleFindMany).toHaveBeenCalledTimes(1);
      expect(mockProductFindMany).not.toHaveBeenCalled();
      expect(result).toEqual({ celebStyles: [celebRow], products: [] });
    });

    it("type=brand이면 셀럽을 조회하지 않고 브랜드명으로만 찾는다", async () => {
      mockProductFindMany.mockResolvedValue([productRow]);

      const result = await searchAll("ZARA", "brand");

      expect(mockStyleFindMany).not.toHaveBeenCalled();
      expect(lastArgs(mockProductFindMany).where.OR).toEqual([
        { brandName: { contains: "ZARA", mode: "insensitive" } },
      ]);
      expect(result).toEqual({ celebStyles: [], products: [productRow] });
    });

    it("type=product이면 셀럽을 조회하지 않고 상품명으로만 찾는다", async () => {
      await searchAll("코트", "product");

      expect(mockStyleFindMany).not.toHaveBeenCalled();
      expect(lastArgs(mockProductFindMany).where.OR).toEqual([
        { productName: { contains: "코트", mode: "insensitive" } },
      ]);
    });
  });

  describe("조회 조건", () => {
    it("셀럽은 이름에 검색어가 포함되면 대소문자 구분 없이 찾는다", async () => {
      await searchAll("IU", "celeb");

      expect(lastArgs(mockStyleFindMany).where).toEqual({
        celebName: { contains: "IU", mode: "insensitive" },
      });
    });

    it.each([undefined, "brand", "product"] as const)(
      "상품 검색(type=%s)은 대표가격 0(구매처 없음)을 제외한다",
      async (type) => {
        await searchAll("코트", type);

        expect(lastArgs(mockProductFindMany).where.representativePrice).toEqual({ gt: 0 });
      },
    );

    it("셀럽과 상품 결과를 각각 20건으로 제한한다", async () => {
      await searchAll("코트");

      expect(lastArgs(mockStyleFindMany).take).toBe(20);
      expect(lastArgs(mockProductFindMany).take).toBe(20);
    });

    it("셀럽은 최신순, 상품은 유사도순으로 정렬하고 id로 순서를 고정한다", async () => {
      await searchAll("코트");

      expect(lastArgs(mockStyleFindMany).orderBy).toEqual([{ createdAt: "desc" }, { id: "asc" }]);
      expect(lastArgs(mockProductFindMany).orderBy).toEqual([
        { similarityScore: "desc" },
        { id: "asc" },
      ]);
    });

    it("검색 결과 카드에 필요한 필드만 select한다", async () => {
      await searchAll("코트");

      expect(lastArgs(mockStyleFindMany).select).toEqual({
        id: true,
        celebName: true,
        imageUrl: true,
        categoryId: true,
      });
      expect(lastArgs(mockProductFindMany).select).toEqual({
        id: true,
        brandName: true,
        productName: true,
        productImageUrl: true,
        representativePrice: true,
      });
    });
  });

  describe("캐시 키", () => {
    it("대소문자와 앞뒤 공백이 달라도 같은 키를 쓰고 목록 TTL을 적용한다", async () => {
      await searchAll("zara");
      const first = lastCacheKey();
      await searchAll("  ZaRa ");

      expect(first).toBe("search:q=zara");
      expect(lastCacheKey()).toBe(first);
      expect(mockWithCacheCall).toHaveBeenLastCalledWith(first, 300);
    });

    it("키만 정규화하고 쿼리에는 받은 검색어를 그대로 쓴다", async () => {
      await searchAll("ZaRa");

      expect(lastCacheKey()).toBe("search:q=zara");
      expect(lastArgs(mockStyleFindMany).where).toEqual({
        celebName: { contains: "ZaRa", mode: "insensitive" },
      });
      expect(lastArgs(mockProductFindMany).where.OR).toEqual([
        { brandName: { contains: "ZaRa", mode: "insensitive" } },
        { productName: { contains: "ZaRa", mode: "insensitive" } },
      ]);
    });

    it("type이 다르면 키가 다르다", async () => {
      const keys: string[] = [];
      for (const type of [undefined, "celeb", "brand", "product"] as const) {
        await searchAll("코트", type);
        keys.push(lastCacheKey());
      }

      expect(new Set(keys).size).toBe(4);
      expect(keys[1]).toContain("type=celeb");
    });

    it("검색어의 구분자 문자는 인코딩되어 type 파라미터와 섞이지 않는다", async () => {
      await searchAll("a&type=celeb");
      const injected = lastCacheKey();
      await searchAll("a", "celeb");

      expect(lastCacheKey()).not.toBe(injected);
    });
  });

  describe("빈 검색어 (호출 측이 걸러야 하는 입력)", () => {
    // 현재 동작을 고정한다: data 계층은 빈 검색어를 거부하지 않는다.
    // API Route(src/app/api/search/route.ts)가 trim 후 빈 값이면 400으로 막는다.
    it("빈 문자열은 거부하지 않고 contains ''로 조회한다", async () => {
      await searchAll("");

      expect(lastCacheKey()).toBe("search:q=");
      expect(lastArgs(mockStyleFindMany).where).toEqual({
        celebName: { contains: "", mode: "insensitive" },
      });
      expect(lastArgs(mockProductFindMany).take).toBe(20);
    });

    it("공백뿐인 검색어는 빈 문자열과 같은 키를 쓰지만 쿼리에는 공백을 그대로 넣는다", async () => {
      await searchAll("   ");

      expect(lastCacheKey()).toBe("search:q=");
      expect(lastArgs(mockStyleFindMany).where).toEqual({
        celebName: { contains: "   ", mode: "insensitive" },
      });
    });
  });
});
