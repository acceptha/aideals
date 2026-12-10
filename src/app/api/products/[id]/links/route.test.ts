// src/app/api/products/[id]/links/route.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockGetProductById = vi.fn();
const mockGetProductLinks = vi.fn();

vi.mock("@/lib/data/products", () => ({
  getProductById: (...args: unknown[]) => mockGetProductById(...args),
  getProductLinks: (...args: unknown[]) => mockGetProductLinks(...args),
}));

const mockLogInfo = vi.fn();
const mockLogWarn = vi.fn();
vi.mock("@/lib/logger", () => ({
  logger: {
    info: (...args: unknown[]) => mockLogInfo(...args),
    error: vi.fn(),
    warn: (...args: unknown[]) => mockLogWarn(...args),
  },
}));

import { GET } from "./route";

const createCtx = (id: string) => ({ params: Promise.resolve({ id }) });

const mockLinks = [
  {
    id: "link-1",
    productId: "prod-1",
    platformName: "무신사",
    platformLogoUrl: null,
    price: 89000,
    currency: "KRW",
    productUrl: "https://www.musinsa.com/product/1",
    inStock: true,
    lastCheckedAt: new Date().toISOString(),
  },
  {
    id: "link-2",
    productId: "prod-1",
    platformName: "29cm",
    platformLogoUrl: null,
    price: 92000,
    currency: "KRW",
    productUrl: "https://www.29cm.co.kr/product/1",
    inStock: true,
    lastCheckedAt: new Date().toISOString(),
  },
];

describe("GET /api/products/:id/links", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("상품의 구매처 목록을 반환한다", async () => {
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockResolvedValue({
      links: mockLinks,
      stale: false,
      oldestCheckedAt: new Date().toISOString(),
    });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    const res = await GET(req, createCtx("prod-1"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toHaveLength(2);
    expect(body.data[0].platformName).toBe("무신사");
    expect(body.warning).toBeUndefined();
  });

  it("존재하지 않는 상품이면 404를 반환한다", async () => {
    mockGetProductById.mockResolvedValue(null);

    const req = new NextRequest("http://localhost:3000/api/products/invalid/links");
    const res = await GET(req, createCtx("invalid"));
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body.code).toBe("PRODUCT_NOT_FOUND");
  });

  it("sort=price면 'price' 문자열로 호출한다", async () => {
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockResolvedValue({ links: [], stale: false, oldestCheckedAt: null });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links?sort=price");
    await GET(req, createCtx("prod-1"));

    expect(mockGetProductLinks).toHaveBeenCalledWith("prod-1", "price");
  });

  it("sort 미지정이면 'recent' 문자열로 호출한다", async () => {
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockResolvedValue({ links: [], stale: false, oldestCheckedAt: null });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    await GET(req, createCtx("prod-1"));

    expect(mockGetProductLinks).toHaveBeenCalledWith("prod-1", "recent");
  });

  it("잘못된 sort 값이면 400을 반환한다", async () => {
    mockGetProductById.mockResolvedValue({ id: "prod-1" });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links?sort=invalid");
    const res = await GET(req, createCtx("prod-1"));
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_SORT_VALUE");
    expect(mockGetProductLinks).not.toHaveBeenCalled();
  });

  it("없는 상품에 잘못된 sort까지 주면 400이 아니라 404가 우선한다", async () => {
    // 현재 동작: 상품 존재 확인이 쿼리 파라미터 검증보다 먼저 실행된다
    mockGetProductById.mockResolvedValue(null);

    const req = new NextRequest("http://localhost:3000/api/products/invalid/links?sort=invalid");
    const res = await GET(req, createCtx("invalid"));
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body.status).toBe(404);
    expect(body.code).toBe("PRODUCT_NOT_FOUND");
    expect(mockGetProductLinks).not.toHaveBeenCalled();
  });

  it("상품 조회가 예상치 못한 에러를 던지면 내부 메시지 없이 500 표준 에러를 반환한다", async () => {
    mockGetProductById.mockRejectedValue(new Error("connect ECONNREFUSED postgres://admin:pw@db.internal:5432"));

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    const res = await GET(req, createCtx("prod-1"));
    const body = await res.json();

    expect(res.status).toBe(500);
    // 표준 에러 본문만 내보내고 내부 에러 메시지(접속 정보 등)는 노출하지 않는다
    expect(body).toEqual({
      status: 500,
      code: "INTERNAL_SERVER_ERROR",
      message: "서버 내부 오류가 발생했습니다",
    });
    expect(JSON.stringify(body)).not.toContain("db.internal");
    expect(mockGetProductLinks).not.toHaveBeenCalled();
  });

  it("구매처 조회가 예상치 못한 에러를 던지면 내부 메시지 없이 500 표준 에러를 반환한다", async () => {
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockRejectedValue(new Error("connect ECONNREFUSED postgres://admin:pw@db.internal:5432"));

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    const res = await GET(req, createCtx("prod-1"));
    const body = await res.json();

    expect(res.status).toBe(500);
    // 표준 에러 본문만 내보내고 내부 에러 메시지(접속 정보 등)는 노출하지 않는다
    expect(body).toEqual({
      status: 500,
      code: "INTERNAL_SERVER_ERROR",
      message: "서버 내부 오류가 발생했습니다",
    });
    expect(JSON.stringify(body)).not.toContain("db.internal");
  });

  it("스테일 데이터면 warning을 포함하여 반환한다", async () => {
    const staleDate = new Date("2026-04-08T00:00:00Z").toISOString();
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockResolvedValue({
      links: mockLinks,
      stale: true,
      oldestCheckedAt: staleDate,
    });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    const res = await GET(req, createCtx("prod-1"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toHaveLength(2);
    expect(body.warning).toBeDefined();
    expect(body.warning.code).toBe("PRICE_DATA_STALE");
    expect(body.warning.details.cachedAt).toBe(staleDate);
  });

  it("스테일 경고는 문서의 형태(code·message·details.cachedAt)이고 에러와 구분되게 status가 없다", async () => {
    const staleDate = "2026-04-08T00:00:00.000Z";
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockResolvedValue({
      links: mockLinks,
      stale: true,
      oldestCheckedAt: staleDate,
    });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    const res = await GET(req, createCtx("prod-1"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["data", "warning"]);
    expect(body.warning).toEqual({
      code: "PRICE_DATA_STALE",
      message: "가격 데이터가 오래되어 실제와 다를 수 있습니다",
      details: { cachedAt: staleDate },
    });
    expect(body.warning).not.toHaveProperty("status");
    // 경고가 붙어도 목록은 그대로 내려간다
    expect(body.data).toEqual(mockLinks);
  });

  it("스테일 응답은 warn 로그를 남기지 않고 info 로그의 필드로만 기록한다", async () => {
    // 크롤링 주기(하루 1회)가 스테일 기준(6시간)보다 길어 대부분의 요청이 스테일이다.
    // 요청마다 warn을 남기면 실제 경고가 묻힌다
    const staleDate = "2026-04-08T00:00:00.000Z";
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockResolvedValue({
      links: mockLinks,
      stale: true,
      oldestCheckedAt: staleDate,
    });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    const res = await GET(req, createCtx("prod-1"));
    const body = await res.json();

    expect(mockLogWarn).not.toHaveBeenCalled();
    expect(mockLogInfo).toHaveBeenCalledTimes(1);
    expect(mockLogInfo.mock.calls[0][1]).toMatchObject({
      context: "api:products:links",
      data: { productId: "prod-1", count: 2, stale: true, oldestCheckedAt: staleDate },
    });
    // 응답의 경고(API 계약)는 그대로다
    expect(body.warning).toEqual({
      code: "PRICE_DATA_STALE",
      message: "가격 데이터가 오래되어 실제와 다를 수 있습니다",
      details: { cachedAt: staleDate },
    });
  });

  it("스테일이 아니면 info 로그에 stale: false만 남기고 확인 시각은 넣지 않는다", async () => {
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockResolvedValue({
      links: mockLinks,
      stale: false,
      oldestCheckedAt: "2026-04-08T00:00:00.000Z",
    });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    await GET(req, createCtx("prod-1"));

    expect(mockLogWarn).not.toHaveBeenCalled();
    const logged = mockLogInfo.mock.calls[0][1] as { data: Record<string, unknown> };
    expect(logged.data).toEqual({ productId: "prod-1", count: 2, stale: false });
  });

  it("data 계층이 스테일이 아니라고 하면 확인 시각이 오래됐어도 warning 키 자체가 없다", async () => {
    // 6시간 판정은 data 계층(getProductLinks)의 책임이다. 라우트는 stale 플래그만 따른다
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockResolvedValue({
      links: mockLinks,
      stale: false,
      oldestCheckedAt: "2020-01-01T00:00:00.000Z",
    });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    const res = await GET(req, createCtx("prod-1"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).not.toHaveProperty("warning");
    expect(Object.keys(body)).toEqual(["data"]);
  });

  it("구매처가 없으면 빈 data만 반환하고 warning은 없다", async () => {
    mockGetProductById.mockResolvedValue({ id: "prod-1" });
    mockGetProductLinks.mockResolvedValue({ links: [], stale: false, oldestCheckedAt: null });

    const req = new NextRequest("http://localhost:3000/api/products/prod-1/links");
    const res = await GET(req, createCtx("prod-1"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ data: [] });
  });
});
