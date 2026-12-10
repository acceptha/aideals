// src/app/api/styles/route.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockGetStylesPage = vi.fn();

vi.mock("@/lib/data/styles", () => ({
  getStylesPage: (...args: unknown[]) => mockGetStylesPage(...args),
}));

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { GET } from "./route";

const mockCtx = { params: Promise.resolve({}) };

const createStyles = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `style-${i + 1}`,
    celebName: `셀럽${i + 1}`,
    imageUrl: `https://placehold.co/400`,
    categoryId: "seed-cat-outer",
    colors: ["black"],
    gender: "female",
    season: "spring",
    createdAt: `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
  }));

describe("GET /api/styles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("필터 없이 요청하면 스타일 목록을 페이지네이션과 함께 반환한다", async () => {
    const styles = createStyles(3);
    mockGetStylesPage.mockResolvedValue({ styles, total: 3 });

    const req = new NextRequest("http://localhost:3000/api/styles");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toHaveLength(3);
    expect(body.pagination.total).toBe(3);
  });

  it("categoryId로 필터할 수 있다", async () => {
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    const req = new NextRequest("http://localhost:3000/api/styles?categoryId=seed-cat-top");
    await GET(req, mockCtx);

    expect(mockGetStylesPage).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: "seed-cat-top" }),
    );
  });

  it("gender=male로 필터하면 data 계층에 gender가 전달된다", async () => {
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    const req = new NextRequest("http://localhost:3000/api/styles?gender=male");
    await GET(req, mockCtx);

    expect(mockGetStylesPage).toHaveBeenCalledWith(
      expect.objectContaining({ gender: "male" }),
    );
  });

  it("sort 미지정이면 data 계층의 기본 정렬(계절 우선)에 맡긴다", async () => {
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    await GET(new NextRequest("http://localhost:3000/api/styles"), mockCtx);

    expect(mockGetStylesPage.mock.calls[0][0].sort).toBeUndefined();
  });

  it("sort=celebName_asc를 data 계층에 전달한다", async () => {
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    const req = new NextRequest("http://localhost:3000/api/styles?sort=celebName_asc");
    await GET(req, mockCtx);

    expect(mockGetStylesPage).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "celebName_asc" }),
    );
  });

  it("page와 limit을 data 계층에 전달하고 페이지네이션 정보를 반환한다", async () => {
    // DB가 이미 한 페이지만 잘라서 돌려준다
    mockGetStylesPage.mockResolvedValue({ styles: createStyles(5), total: 25 });

    const req = new NextRequest("http://localhost:3000/api/styles?page=2&limit=5");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(mockGetStylesPage).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, limit: 5 }),
    );
    expect(body.data).toHaveLength(5);
    expect(body.pagination).toEqual({
      page: 2,
      limit: 5,
      total: 25,
      totalPages: 5,
    });
  });

  it("결과가 0건이면 빈 배열과 totalPages 1을 반환한다", async () => {
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    const res = await GET(new NextRequest("http://localhost:3000/api/styles"), mockCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual([]);
    expect(body.pagination).toEqual({ page: 1, limit: 20, total: 0, totalPages: 1 });
  });

  it("잘못된 sort 값이면 400을 반환한다", async () => {
    const req = new NextRequest("http://localhost:3000/api/styles?sort=price");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_SORT_VALUE");
  });

  it("잘못된 gender 값이면 400을 반환한다", async () => {
    const req = new NextRequest("http://localhost:3000/api/styles?gender=other");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_FILTER_VALUE");
  });

  it("page가 음수면 400을 반환한다", async () => {
    const req = new NextRequest("http://localhost:3000/api/styles?page=-1");
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_PAGINATION");
  });

  it("limit이 소수면 DB까지 가지 않고 400을 반환한다", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/styles?sort=createdAt_desc&limit=1.5",
    );
    const res = await GET(req, mockCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_PAGINATION");
    expect(body.details).toEqual(expect.objectContaining({ field: "limit" }));
    expect(mockGetStylesPage).not.toHaveBeenCalled();
  });

  it("page가 소수이거나 상한을 넘으면 400을 반환한다", async () => {
    for (const page of ["1.3", "Infinity", "1e30", "10001"]) {
      const res = await GET(
        new NextRequest(`http://localhost:3000/api/styles?page=${page}`),
        mockCtx,
      );
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.code).toBe("INVALID_PAGINATION");
    }
    expect(mockGetStylesPage).not.toHaveBeenCalled();
  });

  it("data 계층이 예상치 못한 에러를 던지면 내부 메시지 없이 500 표준 에러를 반환한다", async () => {
    mockGetStylesPage.mockRejectedValue(new Error("connect ECONNREFUSED postgres://admin:pw@db.internal:5432"));

    const res = await GET(new NextRequest("http://localhost:3000/api/styles"), mockCtx);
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

  it("page가 빈 값이면 기본값 1로 조회한다", async () => {
    mockGetStylesPage.mockResolvedValue({ styles: [], total: 0 });

    const res = await GET(new NextRequest("http://localhost:3000/api/styles?page="), mockCtx);

    expect(res.status).toBe(200);
    expect(mockGetStylesPage).toHaveBeenCalledWith(expect.objectContaining({ page: 1 }));
  });
});
