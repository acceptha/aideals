import { describe, it, expect, vi, beforeEach } from "vitest";

// ── auth mock ──
let mockSession: unknown = null;
vi.mock("@/lib/auth", () => ({
  auth: () => Promise.resolve(mockSession),
}));

// ── next/navigation mock ──
// 실제 redirect처럼 throw해서 이후 코드가 실행되지 않게 한다
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));

import { requireAdminPage } from "./requireAdminPage";

describe("requireAdminPage", () => {
  beforeEach(() => {
    mockSession = null;
  });

  it("세션이 없으면 /login으로 보낸다", async () => {
    mockSession = null;

    await expect(requireAdminPage()).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("user가 없는 세션 객체도 /login으로 보낸다", async () => {
    mockSession = { expires: "2099-01-01T00:00:00.000Z" };

    await expect(requireAdminPage()).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("role이 user면 /로 보낸다", async () => {
    mockSession = { user: { id: "u2", role: "user" } };

    await expect(requireAdminPage()).rejects.toThrow(/^NEXT_REDIRECT:\/$/);
  });

  it("role이 없는 사용자도 /로 보낸다", async () => {
    mockSession = { user: { id: "u3" } };

    await expect(requireAdminPage()).rejects.toThrow(/^NEXT_REDIRECT:\/$/);
  });

  it("role이 admin이면 세션을 그대로 반환한다", async () => {
    const session = { user: { id: "u1", role: "admin" } };
    mockSession = session;

    await expect(requireAdminPage()).resolves.toBe(session);
  });
});
