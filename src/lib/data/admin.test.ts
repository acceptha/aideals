import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Prisma mock ──
// 트랜잭션 안의 쓰기는 tx 클라이언트로만 실행된다. $transaction은 콜백을 tx로 실행하고,
// 콜백이 reject하면 그대로 reject한다 (실제 DB에서는 이때 롤백된다).
const events: string[] = [];
const mockLinkCreate = vi.fn();
const mockLinkUpdate = vi.fn();
const mockLinkDelete = vi.fn();
const mockProductFindUnique = vi.fn();
const mockProductUpdate = vi.fn();
const tx = {
  purchaseLink: {
    create: (...args: unknown[]) => mockLinkCreate(...args),
    update: (...args: unknown[]) => mockLinkUpdate(...args),
    delete: (...args: unknown[]) => mockLinkDelete(...args),
  },
  similarProduct: {
    findUnique: (...args: unknown[]) => mockProductFindUnique(...args),
    update: (...args: unknown[]) => mockProductUpdate(...args),
  },
};
const mockTransaction = vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => {
  events.push("tx:begin");
  try {
    const result = await callback(tx);
    events.push("tx:commit");
    return result;
  } catch (err) {
    events.push("tx:rollback");
    throw err;
  }
});
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: (callback: (client: typeof tx) => Promise<unknown>) => mockTransaction(callback),
  },
}));

// ── Cache mock ──
const mockInvalidateCache = vi.fn();
vi.mock("@/lib/cache", () => ({
  invalidateCache: (...args: unknown[]) => mockInvalidateCache(...args),
}));

// ── products mock ──
const mockSyncRepresentativePrice = vi.fn();
vi.mock("@/lib/data/products", () => ({
  syncRepresentativePrice: (...args: unknown[]) => mockSyncRepresentativePrice(...args),
}));

import { createLink, deleteLink, updateLink, updateProduct } from "./admin";

const LINK_INPUT = {
  productId: "prod-1",
  platformName: "가게A",
  price: 45000,
  productUrl: "https://shop-a.test/products/1",
  inStock: true,
};

const PRODUCT_INPUT = {
  styleId: "style-1",
  brandName: "브랜드",
  productName: "상품",
  productImageUrl: "https://img.test/p.jpg",
  representativePrice: 99000,
  similarityScore: 0.8,
};

/** 호출된 캐시 패턴 목록 (정렬) */
const invalidatedPatterns = (): string[] =>
  mockInvalidateCache.mock.calls.map(([pattern]) => String(pattern)).sort();

const PRODUCT_CACHE_PATTERNS = ["product:prod-1*", "search:*", "style:style-1:products*"];

beforeEach(() => {
  vi.clearAllMocks();
  events.length = 0;
  mockLinkCreate.mockImplementation(async () => {
    events.push("link:write");
    return { id: "link-1", ...LINK_INPUT };
  });
  mockLinkUpdate.mockImplementation(async () => {
    events.push("link:write");
    return { id: "link-1", ...LINK_INPUT };
  });
  mockLinkDelete.mockImplementation(async () => {
    events.push("link:write");
    return { productId: "prod-1" };
  });
  mockSyncRepresentativePrice.mockImplementation(async () => {
    events.push("sync");
    return "style-1";
  });
  mockInvalidateCache.mockImplementation(async () => {
    events.push("invalidate");
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createLink", () => {
  it("구매처 생성과 대표가격 갱신을 한 트랜잭션에서 실행하고, 커밋 후 캐시를 무효화한다", async () => {
    const result = await createLink(LINK_INPUT);

    expect(result).toMatchObject({ id: "link-1", productId: "prod-1" });
    expect(mockLinkCreate).toHaveBeenCalledWith({ data: LINK_INPUT });
    expect(mockSyncRepresentativePrice).toHaveBeenCalledWith("prod-1", tx);
    expect(events).toEqual([
      "tx:begin",
      "link:write",
      "sync",
      "tx:commit",
      "invalidate",
      "invalidate",
      "invalidate",
    ]);
    expect(invalidatedPatterns()).toEqual(PRODUCT_CACHE_PATTERNS);
  });

  it("대표가격 갱신이 실패하면 트랜잭션이 롤백되고 캐시는 건드리지 않는다", async () => {
    mockSyncRepresentativePrice.mockRejectedValue(new Error("DB 오류"));

    await expect(createLink(LINK_INPUT)).rejects.toThrow("DB 오류");

    // 생성은 트랜잭션 안에서 실행됐고, 콜백이 reject해 함께 롤백된다 (재시도해도 중복되지 않는다)
    expect(events).toEqual(["tx:begin", "link:write", "tx:rollback"]);
    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });
});

describe("updateLink", () => {
  it("수정된 구매처의 상품 대표가격을 같은 트랜잭션에서 갱신하고, 커밋 후 캐시를 무효화한다", async () => {
    const data = { price: 39000, inStock: false };

    await updateLink("link-1", data);

    expect(mockLinkUpdate).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { ...data, lastCheckedAt: expect.any(Date) },
    });
    expect(mockSyncRepresentativePrice).toHaveBeenCalledWith("prod-1", tx);
    expect(events.slice(0, 4)).toEqual(["tx:begin", "link:write", "sync", "tx:commit"]);
    expect(invalidatedPatterns()).toEqual(PRODUCT_CACHE_PATTERNS);
  });

  it("관리자가 수정한 시각을 가격 확인 시각(lastCheckedAt)으로 기록해 스테일 경고가 해제되게 한다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T03:00:00.000Z"));

    await updateLink("link-1", { price: 39000 });

    expect(mockLinkUpdate).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { price: 39000, lastCheckedAt: new Date("2026-12-10T03:00:00.000Z") },
    });
  });

  it("폼이 넘긴 값에 lastCheckedAt이 있어도 수정 시각으로 덮어쓴다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T03:00:00.000Z"));

    await updateLink("link-1", { price: 39000, lastCheckedAt: new Date("2020-01-01T00:00:00.000Z") });

    const { data } = mockLinkUpdate.mock.calls[0][0];
    expect(data.lastCheckedAt).toEqual(new Date("2026-12-10T03:00:00.000Z"));
  });

  it("대표가격 갱신이 실패하면 트랜잭션이 롤백되고 캐시는 건드리지 않는다", async () => {
    mockSyncRepresentativePrice.mockRejectedValue(new Error("DB 오류"));

    await expect(updateLink("link-1", { price: 39000 })).rejects.toThrow("DB 오류");

    expect(events).toEqual(["tx:begin", "link:write", "tx:rollback"]);
    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });
});

describe("deleteLink", () => {
  it("삭제된 구매처의 상품 대표가격을 같은 트랜잭션에서 갱신하고, 커밋 후 캐시를 무효화한다", async () => {
    const result = await deleteLink("link-1");

    expect(result).toEqual({ productId: "prod-1" });
    expect(mockLinkDelete).toHaveBeenCalledWith({
      where: { id: "link-1" },
      select: { productId: true },
    });
    expect(mockSyncRepresentativePrice).toHaveBeenCalledWith("prod-1", tx);
    expect(events.slice(0, 4)).toEqual(["tx:begin", "link:write", "sync", "tx:commit"]);
    expect(invalidatedPatterns()).toEqual(PRODUCT_CACHE_PATTERNS);
  });

  it("대표가격 갱신이 실패하면 트랜잭션이 롤백되고 캐시는 건드리지 않는다", async () => {
    mockSyncRepresentativePrice.mockRejectedValue(new Error("DB 오류"));

    await expect(deleteLink("link-1")).rejects.toThrow("DB 오류");

    expect(events).toEqual(["tx:begin", "link:write", "tx:rollback"]);
    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });
});

describe("updateProduct", () => {
  beforeEach(() => {
    mockProductUpdate.mockResolvedValue({ id: "prod-1", ...PRODUCT_INPUT });
  });

  it("구매처가 있으면 폼의 대표가격을 쓰지 않고 구매처 최저가로 맞춘다", async () => {
    mockProductFindUnique.mockResolvedValue({
      styleId: "style-1",
      _count: { purchaseLinks: 2 },
    });

    await updateProduct("prod-1", PRODUCT_INPUT);

    expect(mockProductUpdate).toHaveBeenCalledTimes(1);
    const { where, data } = mockProductUpdate.mock.calls[0][0];
    expect(where).toEqual({ id: "prod-1" });
    expect(data.representativePrice).toBeUndefined();
    expect(data).toMatchObject({ brandName: "브랜드", productName: "상품", styleId: "style-1" });
    expect(mockSyncRepresentativePrice).toHaveBeenCalledWith("prod-1", tx);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(invalidatedPatterns()).toEqual(PRODUCT_CACHE_PATTERNS);
  });

  it("구매처가 없으면 폼의 대표가격을 그대로 저장하고 대표가격을 다시 계산하지 않는다", async () => {
    mockProductFindUnique.mockResolvedValue({
      styleId: "style-1",
      _count: { purchaseLinks: 0 },
    });

    await updateProduct("prod-1", PRODUCT_INPUT);

    expect(mockProductUpdate).toHaveBeenCalledWith({ where: { id: "prod-1" }, data: PRODUCT_INPUT });
    expect(mockSyncRepresentativePrice).not.toHaveBeenCalled();
    expect(invalidatedPatterns()).toEqual(PRODUCT_CACHE_PATTERNS);
  });

  it("구매처 수와 이전 스타일을 한 번의 조회로 읽는다", async () => {
    mockProductFindUnique.mockResolvedValue({
      styleId: "style-1",
      _count: { purchaseLinks: 0 },
    });

    await updateProduct("prod-1", PRODUCT_INPUT);

    expect(mockProductFindUnique).toHaveBeenCalledTimes(1);
    expect(mockProductFindUnique).toHaveBeenCalledWith({
      where: { id: "prod-1" },
      select: { styleId: true, _count: { select: { purchaseLinks: true } } },
    });
  });

  it("다른 스타일로 옮기면 이전 스타일의 상품 목록 캐시도 무효화한다", async () => {
    mockProductFindUnique.mockResolvedValue({
      styleId: "style-old",
      _count: { purchaseLinks: 0 },
    });

    await updateProduct("prod-1", PRODUCT_INPUT);

    expect(mockInvalidateCache).toHaveBeenCalledWith("style:style-1:products*");
    expect(mockInvalidateCache).toHaveBeenCalledWith("style:style-old:products*");
  });

  it("대표가격 갱신이 실패하면 상품 수정도 롤백되고 캐시는 건드리지 않는다", async () => {
    mockProductFindUnique.mockResolvedValue({
      styleId: "style-1",
      _count: { purchaseLinks: 1 },
    });
    mockSyncRepresentativePrice.mockRejectedValue(new Error("DB 오류"));

    await expect(updateProduct("prod-1", PRODUCT_INPUT)).rejects.toThrow("DB 오류");

    expect(events).toEqual(["tx:begin", "tx:rollback"]);
    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });
});
