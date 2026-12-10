import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// ── env mock ──
const SECRET = "test-cron-secret-1234567890";
const mockEnv: { CRON_SECRET: string | undefined } = { CRON_SECRET: SECRET };
vi.mock("@/lib/env", () => ({
  env: new Proxy({} as Record<string, string | undefined>, {
    get: (_, key: string) => mockEnv[key as keyof typeof mockEnv],
  }),
}));

import { hasValidCronSecret } from "./cronAuth";

const createReq = (authorization?: string) =>
  new NextRequest("http://localhost:3000/api/cron/crawl", {
    headers: authorization === undefined ? {} : { authorization },
  });

describe("hasValidCronSecret", () => {
  beforeEach(() => {
    mockEnv.CRON_SECRET = SECRET;
  });

  it("Bearer 토큰이 CRON_SECRET과 같으면 true를 반환한다", () => {
    expect(hasValidCronSecret(createReq(`Bearer ${SECRET}`))).toBe(true);
  });

  it("길이가 같은 잘못된 토큰이면 false를 반환한다", () => {
    const lastCharChanged = `${SECRET.slice(0, -1)}X`;
    const firstCharChanged = `X${SECRET.slice(1)}`;
    expect(lastCharChanged).toHaveLength(SECRET.length);

    expect(hasValidCronSecret(createReq(`Bearer ${lastCharChanged}`))).toBe(false);
    expect(hasValidCronSecret(createReq(`Bearer ${firstCharChanged}`))).toBe(false);
  });

  it("길이가 다른 토큰이면 예외 없이 false를 반환한다", () => {
    expect(hasValidCronSecret(createReq(`Bearer ${SECRET}0`))).toBe(false);
    expect(hasValidCronSecret(createReq(`Bearer ${SECRET.slice(0, -1)}`))).toBe(false);
  });

  it("Basic 스킴이면 값이 시크릿과 같아도 false를 반환한다", () => {
    expect(hasValidCronSecret(createReq(`Basic ${SECRET}`))).toBe(false);
  });

  it("스킴 없이 시크릿만 보내면 false를 반환한다", () => {
    expect(hasValidCronSecret(createReq(SECRET))).toBe(false);
  });

  it("Authorization 헤더가 없으면 false를 반환한다", () => {
    expect(hasValidCronSecret(createReq())).toBe(false);
  });

  it.each([
    ["빈 문자열", ""],
    ["미설정", undefined],
  ])("CRON_SECRET이 %s이면 빈 토큰의 Bearer 헤더도 false를 반환한다", (_label, secret) => {
    mockEnv.CRON_SECRET = secret;

    expect(hasValidCronSecret(createReq("Bearer "))).toBe(false);
    expect(hasValidCronSecret(createReq("Bearer"))).toBe(false);
    expect(hasValidCronSecret(createReq("Bearer undefined"))).toBe(false);
    expect(hasValidCronSecret(createReq())).toBe(false);
  });
});
