// src/instrumentation.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockError = vi.fn();
vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    error: (...args: unknown[]) => mockError(...args),
  },
}));

import { onRequestError } from "./instrumentation";

const request = {
  path: "/styles?categoryId=c1&q=secret-keyword",
  method: "GET",
  headers: { cookie: "session=abc", authorization: "Bearer token" },
};

const context = {
  routerKind: "App Router",
  routePath: "/styles",
  routeType: "render",
  renderSource: "react-server-components",
  revalidateReason: undefined,
} as const;

describe("onRequestError", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("경로(쿼리스트링 제외), 메서드, 라우트 정보, digest, 스택을 error 레벨로 남긴다", async () => {
    const error = Object.assign(new Error("DB 연결 실패"), { digest: "1234567890" });

    await onRequestError(error, request, context);

    expect(mockError).toHaveBeenCalledOnce();
    const [message, options] = mockError.mock.calls[0];
    expect(message).toBe("요청 처리 중 에러");
    expect(options.context).toBe("onRequestError");
    expect(options.data).toMatchObject({
      method: "GET",
      path: "/styles",
      routePath: "/styles",
      routeType: "render",
      digest: "1234567890",
      error: "DB 연결 실패",
    });
    expect(options.data.stack).toContain("DB 연결 실패");
  });

  it("쿼리스트링과 요청 헤더는 로그에 남기지 않는다", async () => {
    await onRequestError(new Error("boom"), request, context);

    const logged = JSON.stringify(mockError.mock.calls[0]);
    expect(logged).not.toContain("secret-keyword");
    expect(logged).not.toContain("categoryId");
    expect(logged).not.toContain("session=abc");
    expect(logged).not.toContain("Bearer token");
  });

  it("Error가 아닌 값이 던져져도 로그를 남긴다", async () => {
    await onRequestError("문자열 에러", { ...request, path: "/api/search", method: "POST" }, {
      ...context,
      routePath: "/api/search",
      routeType: "route",
    });

    const [, options] = mockError.mock.calls[0];
    expect(options.data).toMatchObject({
      method: "POST",
      path: "/api/search",
      routeType: "route",
      error: "문자열 에러",
    });
    expect(options.data.digest).toBeUndefined();
    expect(options.data.stack).toBeUndefined();
  });
});
