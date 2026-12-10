import { describe, it, expect, vi, beforeEach } from "vitest";

// ── auth mock ──
let mockSession: unknown = null;
vi.mock("@/lib/auth", () => ({
  auth: () => Promise.resolve(mockSession),
}));

import { requireAdmin } from "./requireAdmin";

describe("requireAdmin", () => {
  beforeEach(() => {
    mockSession = null;
  });

  it("세션이 없으면 AUTH_REQUIRED(401)를 던진다", async () => {
    mockSession = null;

    await expect(requireAdmin()).rejects.toMatchObject({
      name: "AppError",
      code: "AUTH_REQUIRED",
      statusCode: 401,
    });
  });

  it("user가 없는 세션 객체는 통과시키지 않는다", async () => {
    // 현재 구현은 session.user.role 접근에서 TypeError가 난다 (AppError가 아니므로 라우트에서는 500).
    // 어떤 형태로든 거부되는 것만 고정한다.
    mockSession = { expires: "2099-01-01T00:00:00.000Z" };

    await expect(requireAdmin()).rejects.toThrow();
  });

  it("role이 user면 AUTH_FORBIDDEN(403)을 던진다", async () => {
    mockSession = { user: { id: "u2", role: "user" } };

    await expect(requireAdmin()).rejects.toMatchObject({
      name: "AppError",
      code: "AUTH_FORBIDDEN",
      statusCode: 403,
    });
  });

  it("role이 없는 사용자도 AUTH_FORBIDDEN(403)으로 거부한다", async () => {
    mockSession = { user: { id: "u3" } };

    await expect(requireAdmin()).rejects.toMatchObject({ code: "AUTH_FORBIDDEN", statusCode: 403 });
  });

  it("role이 admin이면 세션을 그대로 반환한다", async () => {
    const session = { user: { id: "u1", role: "admin" } };
    mockSession = session;

    await expect(requireAdmin()).resolves.toBe(session);
  });
});
