import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Prisma } from "@prisma/client";

// ── Prisma mock ──
const mockQueryRaw = vi.fn();
const mockTransaction = vi.fn();
/** prisma.$transaction 콜백이 받는 트랜잭션 클라이언트의 $queryRaw */
const mockTxQueryRaw = vi.fn();
const mockFindFirst = vi.fn();
const mockProductUpdate = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
    $transaction: (...args: unknown[]) => mockTransaction(...args),
    purchaseLink: {
      findFirst: (...args: unknown[]) => mockFindFirst(...args),
    },
    similarProduct: {
      update: (...args: unknown[]) => mockProductUpdate(...args),
    },
  },
}));

// ── Cache mock ──
vi.mock("@/lib/cache", () => ({
  invalidateCache: vi.fn(),
  CACHE_TTL: { CATEGORY: 86400, STYLE_DETAIL: 600, PRODUCT_DETAIL: 600, LIST: 300, PRICE: 180 },
  withCache: vi.fn(),
  buildCacheKey: vi.fn(),
}));

import { syncRepresentativePrice, syncRepresentativePriceDetailed } from "./products";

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
