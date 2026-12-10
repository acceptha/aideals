// src/app/api/search/route.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockSearchAll = vi.fn();

vi.mock("@/lib/data/search", () => ({
  searchAll: (...args: unknown[]) => mockSearchAll(...args),
}));

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { GET } from "./route";

const mockCtx = { params: Promise.resolve({}) };

const mockCelebStyles = [
  { id: "style-1", celebName: "아이유", imageUrl: "https://placehold.co/400", categoryId: "seed-cat-outer" },
];

const mockProducts = [
  { id: "prod-1", brandName: "ZARA", productName: "오버사이즈 코트", productImageUrl: "https://placehold.co/400", representativePrice: 89000 },
];

describe("GET /api/search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("검색어로 셀럽과 상품을 모두 검색한다", async () => {
    mockSearchAll.mockResolvedValue({ celebStyles: mockCelebStyles, products: mockProducts });

    const req = new NextRequest("http://localhost:3000/api/search?q=아이유");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.celebStyles).toHaveLength(1);
    expect(body.data.products).toHaveLength(1);
  });

  it("공백만 있는 검색어는 400을 반환하고 검색하지 않는다", async () => {
    const req = new NextRequest("http://localhost:3000/api/search?q=%20%20");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("MISSING_REQUIRED_FIELD");
    expect(mockSearchAll).not.toHaveBeenCalled();
  });

  it("50자를 넘는 검색어는 400을 반환한다", async () => {
    const req = new NextRequest(`http://localhost:3000/api/search?q=${"a".repeat(51)}`);
    const res = await GET(req, mockCtx);

    expect(res.status).toBe(400);
    expect(mockSearchAll).not.toHaveBeenCalled();
  });

  it("q 파라미터가 없으면 400을 반환한다", async () => {
    const req = new NextRequest("http://localhost:3000/api/search");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("MISSING_REQUIRED_FIELD");
  });

  it("type=celeb이면 celeb 타입으로 searchAll을 호출한다", async () => {
    mockSearchAll.mockResolvedValue({ celebStyles: mockCelebStyles, products: [] });

    const req = new NextRequest("http://localhost:3000/api/search?q=아이유&type=celeb");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mockSearchAll).toHaveBeenCalledWith("아이유", "celeb");
    expect(body.data.celebStyles).toHaveLength(1);
    expect(body.data.products).toEqual([]);
  });

  it("type=brand이면 brand 타입으로 searchAll을 호출한다", async () => {
    mockSearchAll.mockResolvedValue({ celebStyles: [], products: mockProducts });

    const req = new NextRequest("http://localhost:3000/api/search?q=ZARA&type=brand");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mockSearchAll).toHaveBeenCalledWith("ZARA", "brand");
    expect(body.data.products).toHaveLength(1);
  });

  it("type=product이면 product 타입으로 searchAll을 호출한다", async () => {
    mockSearchAll.mockResolvedValue({ celebStyles: [], products: mockProducts });

    const req = new NextRequest("http://localhost:3000/api/search?q=코트&type=product");
    const res = await GET(req, mockCtx);

    expect(res.status).toBe(200);
    expect(mockSearchAll).toHaveBeenCalledWith("코트", "product");
  });

  it("잘못된 type 값이면 400을 반환한다", async () => {
    const req = new NextRequest("http://localhost:3000/api/search?q=test&type=invalid");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_FILTER_VALUE");
  });

  it("검색 결과가 없으면 빈 배열을 반환한다", async () => {
    mockSearchAll.mockResolvedValue({ celebStyles: [], products: [] });

    const req = new NextRequest("http://localhost:3000/api/search?q=없는검색어");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.celebStyles).toEqual([]);
    expect(body.data.products).toEqual([]);
  });
});
