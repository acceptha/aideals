// src/lib/logger.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// isProduction은 env.ts 로드 시점에 고정되므로 getter로 mock해 테스트에서 바꿀 수 있게 한다
let mockIsProduction = false;
vi.mock("./env", () => ({
  get isProduction() {
    return mockIsProduction;
  },
}));

import { logger } from "./logger";

const parse = (spy: ReturnType<typeof vi.spyOn>): Record<string, unknown> => {
  const [output] = spy.mock.calls[0] as [string];
  return JSON.parse(output) as Record<string, unknown>;
};

describe("logger", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockIsProduction = false;
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("문서화된 형태(level, message, context, timestamp, data, duration)의 JSON 한 줄을 출력한다", () => {
    logger.info("스타일 목록 조회", {
      context: "api:styles",
      data: { gender: "male", page: 1 },
      duration: 142,
    });

    expect(logSpy).toHaveBeenCalledOnce();
    const entry = parse(logSpy);
    expect(entry).toEqual({
      level: "info",
      message: "스타일 목록 조회",
      context: "api:styles",
      timestamp: expect.any(String),
      data: { gender: "male", page: 1 },
      duration: 142,
    });
    expect(new Date(entry.timestamp as string).toISOString()).toBe(entry.timestamp);
  });

  it("옵션이 없으면 level, message, timestamp만 출력한다", () => {
    logger.info("시드 실행");

    expect(Object.keys(parse(logSpy)).sort()).toEqual(["level", "message", "timestamp"]);
  });

  it("레벨에 맞는 console 메서드로 출력한다", () => {
    logger.error("e");
    logger.warn("w");
    logger.info("i");
    logger.debug("d");

    expect(errorSpy).toHaveBeenCalledOnce();
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(logSpy).toHaveBeenCalledTimes(2);
  });

  it("debug는 production에서 출력하지 않는다", () => {
    mockIsProduction = true;

    logger.debug("쿼리 파라미터", { data: { page: 1 } });
    logger.info("i");

    expect(logSpy).toHaveBeenCalledOnce();
    expect(parse(logSpy).level).toBe("info");
  });

  it("순환 참조가 있는 data도 던지지 않고 level, message, timestamp를 출력한다", () => {
    const circular: Record<string, unknown> = { name: "a" };
    circular.self = circular;

    expect(() => logger.error("DB 연결 실패", { context: "prisma", data: circular })).not.toThrow();

    const entry = parse(errorSpy);
    expect(entry.level).toBe("error");
    expect(entry.message).toBe("DB 연결 실패");
    expect(entry.context).toBe("prisma");
    expect(entry.timestamp).toEqual(expect.any(String));
    expect(entry).not.toHaveProperty("data");
    expect(entry.dataError).toContain("직렬화");
  });

  it("BigInt는 문자열로 변환한다", () => {
    expect(() => logger.info("집계", { data: { count: BigInt("9007199254740993") } })).not.toThrow();

    expect(parse(logSpy).data).toEqual({ count: "9007199254740993" });
  });

  it("data 안의 Error는 name, message, stack으로 직렬화한다", () => {
    const err = new TypeError("연결 거부");

    logger.error("실패", { data: { error: err } });

    const data = parse(errorSpy).data as { error: Record<string, unknown> };
    expect(data.error.name).toBe("TypeError");
    expect(data.error.message).toBe("연결 거부");
    expect(data.error.stack).toContain("TypeError: 연결 거부");
  });

  it("data 자체가 Error여도 message와 stack을 남긴다", () => {
    logger.error("실패", { data: new Error("boom") });

    const data = parse(errorSpy).data as Record<string, unknown>;
    expect(data.message).toBe("boom");
    expect(data.stack).toEqual(expect.any(String));
  });
});
