// src/lib/data/styles.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Prisma mock ──
const mockCount = vi.fn();
const mockFindMany = vi.fn();
const mockQueryRaw = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    celebStyle: {
      count: (...args: unknown[]) => mockCount(...args),
      findMany: (...args: unknown[]) => mockFindMany(...args),
    },
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
  },
}));

// ── Cache mock ──
// withCache는 fetcher를 그대로 실행한다(캐시 미스 경로). 키는 호출 인자로 확인한다.
const mockWithCache = vi.fn(
  (_key: string, _ttl: number, fetcher: () => Promise<unknown>) => fetcher(),
);
vi.mock("@/lib/cache", () => ({
  CACHE_TTL: { CATEGORY: 86400, STYLE_DETAIL: 600, PRODUCT_DETAIL: 600, LIST: 300, PRICE: 180 },
  withCache: (key: string, ttl: number, fetcher: () => Promise<unknown>) =>
    mockWithCache(key, ttl, fetcher),
  buildCacheKey: (prefix: string, params: Record<string, unknown>) =>
    `${prefix}:${Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== null)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${String(value)}`)
      .join("&")}`,
}));

import { getStylesPage } from "./styles";

interface SqlFragment {
  values: unknown[];
}

const makeRow = (id: string, season: string) => ({
  id,
  celebName: `셀럽-${id}`,
  imageUrl: `https://placehold.co/${id}`,
  categoryId: "cat-1",
  colors: ["블랙"],
  gender: "female",
  season,
  sourceUrl: null,
  photographer: null,
  sourceName: null,
  licenseType: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
});

const lastCacheKey = (): string => {
  const call = mockWithCache.mock.calls.at(-1);
  if (!call) throw new Error("withCache가 호출되지 않았다");
  return call[0];
};

/** $queryRaw 태그드 템플릿 호출에서 SQL 본문과 바인딩 값을 꺼낸다 */
const lastRawQuery = (): { text: string; values: unknown[] } => {
  const call = mockQueryRaw.mock.calls.at(-1);
  if (!call) throw new Error("$queryRaw가 호출되지 않았다");
  const [strings, ...values] = call as [string[], ...unknown[]];
  return { text: strings.join("?"), values };
};

describe("getStylesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 12월 → 우선 시즌 ["winter", "fall"]
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T03:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("계절 우선 정렬(기본)", () => {
    it("SQL이 돌려준 순서 그대로 반환한다", async () => {
      const rows = [makeRow("b", "winter"), makeRow("c", "fall"), makeRow("a", "summer")];
      mockCount.mockResolvedValue(3);
      mockQueryRaw.mockResolvedValue(rows);

      const result = await getStylesPage({ page: 1, limit: 12 });

      expect(result.total).toBe(3);
      expect(result.styles.map((style) => style.id)).toEqual(["b", "c", "a"]);
      expect(result.styles).toEqual(rows);
    });

    it("건수 1회와 페이지 조회 1회만 보내고 findMany는 쓰지 않는다", async () => {
      mockCount.mockResolvedValue(1);
      mockQueryRaw.mockResolvedValue([makeRow("a", "winter")]);

      await getStylesPage({ page: 1, limit: 12 });

      expect(mockCount).toHaveBeenCalledTimes(1);
      expect(mockQueryRaw).toHaveBeenCalledTimes(1);
      expect(mockFindMany).not.toHaveBeenCalled();
    });

    it("건수 조회가 끝나기를 기다리지 않고 페이지 조회를 함께 보낸다", async () => {
      let resolveCount: (value: number) => void = () => undefined;
      mockCount.mockReturnValue(new Promise<number>((resolve) => { resolveCount = resolve; }));
      mockQueryRaw.mockResolvedValue([]);

      const pending = getStylesPage({ page: 1, limit: 12 });
      await Promise.resolve();

      expect(mockQueryRaw).toHaveBeenCalledTimes(1);
      resolveCount(0);
      await pending;
    });

    it("STYLE_SELECT와 같은 필드명으로 조회하고 limit·offset을 바인딩한다", async () => {
      mockCount.mockResolvedValue(30);
      mockQueryRaw.mockResolvedValue([]);

      await getStylesPage({ page: 3, limit: 12 });

      const { text, values } = lastRawQuery();
      for (const column of [
        'celeb_name AS "celebName"',
        'image_url AS "imageUrl"',
        'category_id AS "categoryId"',
        'source_url AS "sourceUrl"',
        'source_name AS "sourceName"',
        'license_type AS "licenseType"',
        'created_at AS "createdAt"',
      ]) {
        expect(text).toContain(column);
      }
      expect(text).toContain("FROM celeb_styles");
      expect(values.slice(-2)).toEqual([12, 24]);
      // 정렬 가중치에는 현재 달의 우선 시즌이 들어간다
      expect((values[1] as SqlFragment).values).toEqual([["winter", "fall"]]);
    });

    it("total이 0이면 빈 목록과 total 0을 반환한다", async () => {
      mockCount.mockResolvedValue(0);
      mockQueryRaw.mockResolvedValue([]);

      const result = await getStylesPage({ page: 1, limit: 12 });

      expect(result).toEqual({ styles: [], total: 0 });
    });

    it("범위를 벗어난 페이지면 빈 목록과 실제 total을 반환한다", async () => {
      mockCount.mockResolvedValue(5);
      mockQueryRaw.mockResolvedValue([]);

      const result = await getStylesPage({ page: 9, limit: 12 });

      expect(result).toEqual({ styles: [], total: 5 });
    });
  });

  describe("색상 정규화", () => {
    it("색상 순서가 달라도 캐시 키가 같다", async () => {
      mockCount.mockResolvedValue(0);
      mockQueryRaw.mockResolvedValue([]);

      await getStylesPage({ color: "블랙,화이트", page: 1, limit: 12 });
      const first = lastCacheKey();
      await getStylesPage({ color: "화이트,블랙", page: 1, limit: 12 });
      const second = lastCacheKey();

      expect(second).toBe(first);
    });

    it("중복된 색상은 한 번만 쓴다", async () => {
      mockCount.mockResolvedValue(0);
      mockQueryRaw.mockResolvedValue([]);

      await getStylesPage({ color: "블랙,화이트", page: 1, limit: 12 });
      const first = lastCacheKey();
      await getStylesPage({ color: "화이트,블랙,화이트", page: 1, limit: 12 });

      expect(lastCacheKey()).toBe(first);
      expect(mockCount).toHaveBeenLastCalledWith({
        where: { colors: { hasSome: ["블랙", "화이트"] } },
      });
    });

    it("black,,white처럼 빈 항목이 섞이면 빈 항목만 버린다", async () => {
      mockCount.mockResolvedValue(0);
      mockQueryRaw.mockResolvedValue([]);

      await getStylesPage({ color: "black,,white", page: 1, limit: 12 });

      expect(mockCount).toHaveBeenCalledWith({
        where: { colors: { hasSome: ["black", "white"] } },
      });
      expect(lastCacheKey()).toContain("color=black,white");
      // raw SQL의 WHERE 조건에도 같은 목록이 바인딩된다
      const where = lastRawQuery().values[0] as SqlFragment;
      expect(where.values).toEqual([["black", "white"]]);
    });

    it("색상이 없거나 쉼표뿐이면 색상 조건과 키를 만들지 않는다", async () => {
      mockCount.mockResolvedValue(0);
      mockQueryRaw.mockResolvedValue([]);

      await getStylesPage({ color: ",", page: 1, limit: 12 });

      expect(mockCount).toHaveBeenCalledWith({ where: {} });
      expect(lastCacheKey()).not.toContain("color=");
    });
  });

  describe("그 외 정렬", () => {
    it("createdAt_desc는 건수와 findMany를 한 번씩 보내고 raw SQL은 쓰지 않는다", async () => {
      const rows = [makeRow("a", "winter")];
      mockCount.mockResolvedValue(1);
      mockFindMany.mockResolvedValue(rows);

      const result = await getStylesPage({ sort: "createdAt_desc", page: 2, limit: 10 });

      expect(result).toEqual({ styles: rows, total: 1 });
      expect(mockCount).toHaveBeenCalledTimes(1);
      expect(mockFindMany).toHaveBeenCalledTimes(1);
      expect(mockQueryRaw).not.toHaveBeenCalled();
      expect(mockFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: 10,
          take: 10,
        }),
      );
    });

    it("celebName_asc는 이름 오름차순으로 조회한다", async () => {
      mockCount.mockResolvedValue(0);
      mockFindMany.mockResolvedValue([]);

      await getStylesPage({ sort: "celebName_asc", page: 1, limit: 10 });

      expect(mockFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ celebName: "asc" }, { id: "asc" }] }),
      );
    });
  });
});
