import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── redis mock ──
const mockGet = vi.fn();
const mockSet = vi.fn();
const mockScan = vi.fn();
const mockDel = vi.fn();
vi.mock("./redis", () => ({
  redis: {
    get: (...args: unknown[]) => mockGet(...args),
    set: (...args: unknown[]) => mockSet(...args),
    scan: (...args: unknown[]) => mockScan(...args),
    del: (...args: unknown[]) => mockDel(...args),
  },
}));

// ── logger mock ──
const mockWarn = vi.fn();
vi.mock("./logger", () => ({
  logger: { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: (...args: unknown[]) => mockWarn(...args) },
}));

import { buildCacheKey, getCacheStatus, invalidateCache, resetCacheCircuit, withCache } from "./cache";

describe("withCache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    resetCacheCircuit();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("캐시 히트면 fetcher를 호출하지 않는다", async () => {
    mockGet.mockResolvedValue({ v: 1 });
    const fetcher = vi.fn();

    await expect(withCache("k", 60, fetcher)).resolves.toEqual({ v: 1 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("캐시 미스면 fetcher 결과를 TTL과 함께 저장한다", async () => {
    mockGet.mockResolvedValue(null);
    const fetcher = vi.fn().mockResolvedValue({ v: 2 });

    await expect(withCache("k", 60, fetcher)).resolves.toEqual({ v: 2 });
    expect(mockSet).toHaveBeenCalledWith("k", { v: 2 }, { ex: 60 });
  });

  it("캐시 미스여도 Date를 ISO 문자열로 직렬화해 히트와 같은 형태로 반환한다", async () => {
    mockGet.mockResolvedValue(null);
    const createdAt = new Date("2026-01-02T03:04:05.000Z");
    const fetcher = vi.fn().mockResolvedValue({ createdAt, items: [{ at: createdAt }] });

    await expect(withCache("k", 60, fetcher)).resolves.toEqual({
      createdAt: "2026-01-02T03:04:05.000Z",
      items: [{ at: "2026-01-02T03:04:05.000Z" }],
    });
  });

  it("Redis 조회 실패 시 DB로 폴백하고 이후 30초간 Redis를 건너뛴다", async () => {
    mockGet.mockRejectedValue(new Error("fetch failed"));
    const fetcher = vi.fn().mockResolvedValue("db");

    await expect(withCache("k", 60, fetcher)).resolves.toBe("db");
    expect(mockSet).not.toHaveBeenCalled();

    await expect(withCache("k2", 60, fetcher)).resolves.toBe("db");
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockWarn).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(30_001);
    mockGet.mockResolvedValue("cached");

    await expect(withCache("k3", 60, fetcher)).resolves.toBe("cached");
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it("Redis 저장 실패도 서킷을 연다", async () => {
    mockGet.mockResolvedValue(null);
    mockSet.mockRejectedValue(new Error("fetch failed"));
    const fetcher = vi.fn().mockResolvedValue("db");

    await expect(withCache("k", 60, fetcher)).resolves.toBe("db");
    await withCache("k2", 60, fetcher);

    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("Redis 요청이 제한 시간에 걸려 중단되면 DB로 폴백하고 서킷을 연다", async () => {
    // redis.ts의 signal(AbortSignal.timeout)이 만료되면 클라이언트는 TimeoutError로 reject한다
    mockGet.mockRejectedValue(
      new DOMException("The operation was aborted due to timeout", "TimeoutError"),
    );
    const fetcher = vi.fn().mockResolvedValue("db");

    await expect(withCache("k", 60, fetcher)).resolves.toBe("db");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(mockSet).not.toHaveBeenCalled();

    // 서킷이 열려 다음 요청은 타임아웃을 다시 기다리지 않는다
    await expect(withCache("k2", 60, fetcher)).resolves.toBe("db");
    expect(mockGet).toHaveBeenCalledTimes(1);
  });
});

describe("invalidateCache", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    resetCacheCircuit();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("와일드카드가 없는 패턴은 SCAN 없이 바로 DEL한다", async () => {
    mockDel.mockResolvedValue(1);

    await invalidateCache("category:c1");

    expect(mockScan).not.toHaveBeenCalled();
    expect(mockDel).toHaveBeenCalledTimes(1);
    expect(mockDel).toHaveBeenCalledWith("category:c1");
  });

  it("커서를 끝까지 따라가며 일치하는 키를 삭제한다", async () => {
    mockScan
      .mockResolvedValueOnce(["17", ["styles:list:page=1", "styles:list:page=2"]])
      .mockResolvedValueOnce(["42", []])
      .mockResolvedValueOnce(["0", ["styles:list:page=3"]]);
    mockDel.mockResolvedValue(1);

    await invalidateCache("styles:list*");

    expect(mockScan).toHaveBeenCalledTimes(3);
    expect(mockScan).toHaveBeenNthCalledWith(1, "0", { match: "styles:list*", count: 100 });
    expect(mockScan).toHaveBeenNthCalledWith(2, "17", { match: "styles:list*", count: 100 });
    expect(mockScan).toHaveBeenNthCalledWith(3, "42", { match: "styles:list*", count: 100 });
    expect(mockDel).toHaveBeenCalledTimes(2);
    expect(mockDel).toHaveBeenNthCalledWith(1, "styles:list:page=1", "styles:list:page=2");
    expect(mockDel).toHaveBeenNthCalledWith(2, "styles:list:page=3");
  });

  it("일치하는 키가 없으면 DEL을 호출하지 않는다", async () => {
    mockScan.mockResolvedValue(["0", []]);

    await invalidateCache("search:*");

    expect(mockScan).toHaveBeenCalledTimes(1);
    expect(mockDel).not.toHaveBeenCalled();
  });

  it("SCAN이 실패해도 throw하지 않고 서킷을 열어 이후 호출을 건너뛴다", async () => {
    mockScan.mockRejectedValue(new Error("fetch failed"));

    await expect(invalidateCache("search:*")).resolves.toBeUndefined();
    expect(mockScan).toHaveBeenCalledTimes(1);

    // 서킷이 열린 동안에는 SCAN·DEL 모두 시도하지 않는다
    await expect(invalidateCache("search:*")).resolves.toBeUndefined();
    await expect(invalidateCache("category:c1")).resolves.toBeUndefined();
    expect(mockScan).toHaveBeenCalledTimes(1);
    expect(mockDel).not.toHaveBeenCalled();

    // 서킷은 withCache와 공유한다
    const fetcher = vi.fn().mockResolvedValue("db");
    await expect(withCache("k", 60, fetcher)).resolves.toBe("db");
    expect(mockGet).not.toHaveBeenCalled();
  });

  it("DEL 실패도 throw하지 않고 서킷을 연다", async () => {
    mockDel.mockRejectedValue(new Error("fetch failed"));

    await expect(invalidateCache("category:c1")).resolves.toBeUndefined();
    await invalidateCache("styles:list*");

    expect(mockDel).toHaveBeenCalledTimes(1);
    expect(mockScan).not.toHaveBeenCalled();
  });

  it("withCache 실패로 열린 서킷 동안에도 건너뛴다", async () => {
    mockGet.mockRejectedValue(new Error("fetch failed"));
    await withCache("k", 60, vi.fn().mockResolvedValue("db"));

    await invalidateCache("styles:list*");

    expect(mockScan).not.toHaveBeenCalled();
  });

  it("연속 실패해도 경고는 서킷 구간당 한 번만 남긴다", async () => {
    mockScan.mockRejectedValue(new Error("fetch failed"));

    // 같은 구간: 동시에 여러 패턴이 실패해도 1회
    await Promise.all([
      invalidateCache("styles:list*"),
      invalidateCache("style:s1*"),
      invalidateCache("search:*"),
    ]);
    await invalidateCache("search:*");
    expect(mockWarn).toHaveBeenCalledTimes(1);

    // 구간이 끝나면 다시 시도하고, 또 실패하면 그 구간에서 1회
    vi.advanceTimersByTime(30_001);
    await invalidateCache("search:*");
    await invalidateCache("search:*");
    expect(mockScan).toHaveBeenCalledTimes(4);
    expect(mockWarn).toHaveBeenCalledTimes(2);
  });
});

describe("getCacheStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    resetCacheCircuit();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("Redis가 설정되어 있고 서킷이 닫혀 있으면 ok다", () => {
    expect(getCacheStatus()).toBe("ok");
  });

  it("withCache 실패로 서킷이 열리면 circuit_open이고 30초 뒤 ok로 돌아온다", async () => {
    mockGet.mockRejectedValue(new Error("redis down"));
    await withCache("k", 60, vi.fn().mockResolvedValue(1));

    expect(getCacheStatus()).toBe("circuit_open");

    vi.advanceTimersByTime(29_999);
    expect(getCacheStatus()).toBe("circuit_open");

    vi.advanceTimersByTime(1);
    expect(getCacheStatus()).toBe("ok");
  });

  it("invalidateCache 실패로 열린 서킷도 circuit_open으로 보고한다", async () => {
    mockDel.mockRejectedValue(new Error("redis down"));
    await invalidateCache("category:1");

    expect(getCacheStatus()).toBe("circuit_open");
  });

  it("상태 확인은 Redis를 호출하지 않는다", () => {
    getCacheStatus();

    expect(mockGet).not.toHaveBeenCalled();
    expect(mockSet).not.toHaveBeenCalled();
    expect(mockScan).not.toHaveBeenCalled();
    expect(mockDel).not.toHaveBeenCalled();
  });

  it("Redis 클라이언트가 없으면 disabled다", async () => {
    vi.resetModules();
    vi.doMock("./redis", () => ({ redis: null }));
    try {
      const { getCacheStatus: getStatusWithoutRedis } = await import("./cache");
      expect(getStatusWithoutRedis()).toBe("disabled");
    } finally {
      vi.doUnmock("./redis");
      vi.resetModules();
    }
  });
});

describe("buildCacheKey", () => {
  it("파라미터를 정렬하고 빈 값은 제외한다", () => {
    expect(buildCacheKey("styles", { page: 1, gender: "female", color: undefined })).toBe(
      "styles:gender=female&page=1",
    );
    expect(buildCacheKey("styles", {})).toBe("styles");
  });

  it("값에 구분자가 들어 있어도 다른 파라미터 조합과 키가 겹치지 않는다", () => {
    const injected = buildCacheKey("styles:list", { color: "red&gender=male", page: 1 });
    const real = buildCacheKey("styles:list", { color: "red", gender: "male", page: 1 });
    expect(injected).not.toBe(real);
    expect(injected).toBe("styles:list:color=red%26gender%3Dmale&page=1");

    expect(buildCacheKey("search", { q: "a:type=celeb" })).not.toBe(
      buildCacheKey("search", { q: "a", type: "celeb" }),
    );
    expect(buildCacheKey("search", { q: "a&type=celeb" })).not.toBe(
      buildCacheKey("search", { q: "a", type: "celeb" }),
    );
    expect(buildCacheKey("k", { color: ["a,b"] })).not.toBe(
      buildCacheKey("k", { color: ["a", "b"] }),
    );
  });

  it("prefix와 `:` 구조는 그대로라 prefix 패턴 무효화와 호환된다", () => {
    expect(buildCacheKey("styles:list", { page: 1 }).startsWith("styles:list:")).toBe(true);
    expect(buildCacheKey("style:s1:products", { sort: "price" })).toBe(
      "style:s1:products:sort=price",
    );
    expect(buildCacheKey("product:p1:links", { sort: "price" })).toBe(
      "product:p1:links:sort=price",
    );
    expect(buildCacheKey("search", { q: "나이키 후드", type: "brand" }).startsWith("search:q=")).toBe(
      true,
    );
  });
});
