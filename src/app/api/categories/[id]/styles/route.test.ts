// src/app/api/categories/[id]/styles/route.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockGetCategoryById = vi.fn();
const mockGetStylesPage = vi.fn();

vi.mock("@/lib/data/categories", () => ({
  getCategoryById: (...args: unknown[]) => mockGetCategoryById(...args),
}));

vi.mock("@/lib/data/styles", () => ({
  getStylesPage: (...args: unknown[]) => mockGetStylesPage(...args),
}));

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { GET } from "./route";

const createCtx = (id: string) => ({ params: Promise.resolve({ id }) });

const mockStyles = [
  {
    id: "style-1",
    celebName: "아이유",
    imageUrl: "https://placehold.co/400",
    categoryId: "seed-cat-outer",
    colors: ["black"],
    gender: "female",
    season: "spring",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

describe("GET /api/categories/:id/styles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("카테고리의 스타일 목록을 페이지네이션과 함께 반환한다", async () => {
    mockGetCategoryById.mockResolvedValue({ id: "seed-cat-outer", name: "아우터" });
    mockGetStylesPage.mockResolvedValue({ styles: mockStyles, total: 1 });

    const req = new NextRequest("http://localhost:3000/api/categories/seed-cat-outer/styles");
    const res = await GET(req, createCtx("seed-cat-outer"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mockGetStylesPage).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: "seed-cat-outer", page: 1, limit: 20 }),
    );
    expect(body.data).toHaveLength(1);
    expect(body.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
  });

  it("결과가 0건이면 빈 배열과 totalPages 1을 반환한다", async () => {
    mockGetCategoryById.mockResolvedValue({ id: "seed-cat-outer", name: "아우터" });
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    const req = new NextRequest("http://localhost:3000/api/categories/seed-cat-outer/styles");
    const res = await GET(req, createCtx("seed-cat-outer"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual([]);
    expect(body.pagination).toEqual({ page: 1, limit: 20, total: 0, totalPages: 1 });
  });

  it("존재하지 않는 카테고리면 404를 반환한다", async () => {
    mockGetCategoryById.mockResolvedValue(null);

    const req = new NextRequest("http://localhost:3000/api/categories/invalid/styles");
    const res = await GET(req, createCtx("invalid"));
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body.code).toBe("CATEGORY_NOT_FOUND");
  });

  it("존재하지 않는 카테고리면 스타일 조회 결과와 무관하게 404를 반환한다", async () => {
    mockGetCategoryById.mockResolvedValue(null);
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    const req = new NextRequest("http://localhost:3000/api/categories/invalid/styles");
    const res = await GET(req, createCtx("invalid"));
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body.code).toBe("CATEGORY_NOT_FOUND");
  });

  it("존재하지 않는 카테고리면 쿼리 값이 잘못되어도 404가 우선한다", async () => {
    mockGetCategoryById.mockResolvedValue(null);

    const req = new NextRequest("http://localhost:3000/api/categories/invalid/styles?gender=invalid");
    const res = await GET(req, createCtx("invalid"));
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body.code).toBe("CATEGORY_NOT_FOUND");
    expect(mockGetStylesPage).not.toHaveBeenCalled();
  });

  it("gender 필터를 적용할 수 있다", async () => {
    mockGetCategoryById.mockResolvedValue({ id: "seed-cat-outer", name: "아우터" });
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    const req = new NextRequest("http://localhost:3000/api/categories/seed-cat-outer/styles?gender=male");
    await GET(req, createCtx("seed-cat-outer"));

    expect(mockGetStylesPage).toHaveBeenCalledWith(
      expect.objectContaining({ gender: "male" }),
    );
  });

  it("color 필터를 적용할 수 있다", async () => {
    mockGetCategoryById.mockResolvedValue({ id: "seed-cat-outer", name: "아우터" });
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    const req = new NextRequest("http://localhost:3000/api/categories/seed-cat-outer/styles?color=black,white");
    await GET(req, createCtx("seed-cat-outer"));

    expect(mockGetStylesPage).toHaveBeenCalledWith(
      expect.objectContaining({ color: "black,white" }),
    );
  });

  it("잘못된 gender 값이면 400을 반환한다", async () => {
    mockGetCategoryById.mockResolvedValue({ id: "seed-cat-outer", name: "아우터" });

    const req = new NextRequest("http://localhost:3000/api/categories/seed-cat-outer/styles?gender=invalid");
    const res = await GET(req, createCtx("seed-cat-outer"));
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_FILTER_VALUE");
  });
});
