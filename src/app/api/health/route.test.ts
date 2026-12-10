// src/app/api/health/route.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import type { RouteContext } from "@/lib/api/withErrorHandler";

// ── env mock ──
const CRON_SECRET = "test-cron-secret-1234567890";
const mockEnv: { CRON_SECRET: string | undefined } = { CRON_SECRET };
vi.mock("@/lib/env", () => ({
  env: new Proxy({} as Record<string, string | undefined>, {
    get: (_, key: string) => mockEnv[key as keyof typeof mockEnv],
  }),
}));

// ── prisma mock (data 계층은 실제 코드를 쓴다) ──
const mockQueryRaw = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: { $queryRaw: (...args: unknown[]) => mockQueryRaw(...args) },
}));

// ── cache mock ──
const mockGetCacheStatus = vi.fn();
vi.mock("@/lib/cache", () => ({
  getCacheStatus: () => mockGetCacheStatus(),
}));

// ── logger mock ──
const mockLogError = vi.fn();
const mockLogWarn = vi.fn();
vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    debug: vi.fn(),
    error: (...args: unknown[]) => mockLogError(...args),
    warn: (...args: unknown[]) => mockLogWarn(...args),
  },
}));

import { HEALTH_DB_TIMEOUT_MS } from "@/lib/data/health";
import { GET, dynamic } from "./route";

const INTERNAL_ERROR = "connect ECONNREFUSED postgres://admin:pw@db.internal:5432";
const LATEST_MIGRATION = "20261210000100_add_link_last_attempted_at";

const createReq = (token?: string) => {
  const headers: Record<string, string> = {};
  if (token) headers["authorization"] = `Bearer ${token}`;
  return new NextRequest("http://localhost:3000/api/health", { headers });
};

const dummyCtx: RouteContext = { params: Promise.resolve({}) };

/** 태그드 템플릿 호출의 SQL 본문 */
const sqlOf = (call: unknown[]): string => (call[0] as string[]).join("");

/** SELECT 1은 성공하고 마이그레이션 조회는 주어진 결과를 따른다 */
const mockDbUp = (migration: () => Promise<unknown>) => {
  mockQueryRaw.mockImplementation((strings: string[]) =>
    strings.join("").includes("_prisma_migrations")
      ? migration()
      : Promise.resolve([{ "?column?": 1 }]),
  );
};

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.CRON_SECRET = CRON_SECRET;
    mockGetCacheStatus.mockReturnValue("disabled");
    mockDbUp(() => Promise.resolve([{ migration_name: LATEST_MIGRATION }]));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("DB가 정상이고 Redis가 없으면 200과 cache: disabled를 반환한다", async () => {
    const res = await GET(createReq(), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["cache", "db", "status", "timestamp"]);
    expect(body).toMatchObject({ status: "ok", db: "ok", cache: "disabled" });
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
  });

  it("DB와 캐시가 모두 정상이면 status: ok다", async () => {
    mockGetCacheStatus.mockReturnValue("ok");

    const res = await GET(createReq(), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "ok", db: "ok", cache: "ok" });
  });

  it("캐시 서킷이 열려 있으면 200이지만 status: degraded와 cache: circuit_open을 알린다", async () => {
    mockGetCacheStatus.mockReturnValue("circuit_open");

    const res = await GET(createReq(), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "degraded", db: "ok", cache: "circuit_open" });
  });

  it("DB 쿼리가 실패하면 503을 반환하고 내부 에러 메시지는 로그에만 남긴다", async () => {
    mockQueryRaw.mockRejectedValue(new Error(INTERNAL_ERROR));

    const res = await GET(createReq(), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(Object.keys(body).sort()).toEqual(["cache", "db", "status", "timestamp"]);
    expect(body).toMatchObject({ status: "down", db: "down", cache: "disabled" });
    expect(JSON.stringify(body)).not.toContain("db.internal");
    expect(JSON.stringify(body)).not.toContain("ECONNREFUSED");
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(mockLogError.mock.calls[0][1]).toMatchObject({
      context: "health",
      data: { error: INTERNAL_ERROR },
    });
  });

  it("DB가 제한 시간 안에 응답하지 않으면 기다리지 않고 503을 반환한다", async () => {
    vi.useFakeTimers();
    mockQueryRaw.mockReturnValue(new Promise(() => {})); // 끝나지 않는 쿼리

    const pending = GET(createReq(), dummyCtx);
    await vi.advanceTimersByTimeAsync(HEALTH_DB_TIMEOUT_MS);
    const res = await pending;
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body).toMatchObject({ status: "down", db: "down" });
  });

  it("DB가 내려가도 캐시 상태는 함께 보고한다", async () => {
    mockQueryRaw.mockRejectedValue(new Error(INTERNAL_ERROR));
    mockGetCacheStatus.mockReturnValue("circuit_open");

    const res = await GET(createReq(), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body).toMatchObject({ status: "down", db: "down", cache: "circuit_open" });
  });

  it("응답은 캐시되지 않는다 (force-dynamic + no-store)", async () => {
    const res = await GET(createReq(), dummyCtx);

    expect(dynamic).toBe("force-dynamic");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  describe("마이그레이션 이름 (CRON_SECRET 인증 시에만)", () => {
    it("토큰이 없으면 migration 필드가 없고 마이그레이션 테이블을 조회하지 않는다", async () => {
      const res = await GET(createReq(), dummyCtx);
      const body = await res.json();

      expect(body).not.toHaveProperty("migration");
      expect(mockQueryRaw).toHaveBeenCalledTimes(1);
      expect(sqlOf(mockQueryRaw.mock.calls[0])).not.toContain("_prisma_migrations");
    });

    it("토큰이 틀리면 migration 필드가 없다", async () => {
      const res = await GET(createReq("wrong-secret-1234567890-xxxx"), dummyCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).not.toHaveProperty("migration");
      expect(mockQueryRaw).toHaveBeenCalledTimes(1);
    });

    it("CRON_SECRET이 설정되지 않았으면 어떤 토큰으로도 migration을 볼 수 없다", async () => {
      mockEnv.CRON_SECRET = undefined;

      const res = await GET(createReq(CRON_SECRET), dummyCtx);
      const body = await res.json();

      expect(body).not.toHaveProperty("migration");
    });

    it("유효한 토큰이면 마지막으로 적용된 마이그레이션 이름을 포함한다", async () => {
      const res = await GET(createReq(CRON_SECRET), dummyCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toMatchObject({ status: "ok", db: "ok", migration: LATEST_MIGRATION });
      expect(sqlOf(mockQueryRaw.mock.calls[1])).toContain("finished_at IS NOT NULL");
    });

    it("마이그레이션 조회가 실패해도 200을 유지하고 migration: null을 반환한다", async () => {
      mockDbUp(() => Promise.reject(new Error(INTERNAL_ERROR)));

      const res = await GET(createReq(CRON_SECRET), dummyCtx);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toMatchObject({ status: "ok", db: "ok", migration: null });
      expect(JSON.stringify(body)).not.toContain("db.internal");
      expect(mockLogWarn).toHaveBeenCalledTimes(1);
    });

    it("적용된 마이그레이션이 없으면 migration: null이다", async () => {
      mockDbUp(() => Promise.resolve([]));

      const res = await GET(createReq(CRON_SECRET), dummyCtx);
      const body = await res.json();

      expect(body.migration).toBeNull();
    });

    it("DB가 내려가 있으면 유효한 토큰이어도 마이그레이션을 조회하지 않고 503을 반환한다", async () => {
      mockQueryRaw.mockRejectedValue(new Error(INTERNAL_ERROR));

      const res = await GET(createReq(CRON_SECRET), dummyCtx);
      const body = await res.json();

      expect(res.status).toBe(503);
      expect(body).toMatchObject({ status: "down", db: "down", migration: null });
      expect(mockQueryRaw).toHaveBeenCalledTimes(1);
    });
  });
});
