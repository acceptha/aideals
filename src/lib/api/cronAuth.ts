// src/lib/api/cronAuth.ts
// Authorization: Bearer <CRON_SECRET> 검증 (Vercel Cron, 운영 스크립트용).
// CRON_SECRET이 설정되지 않았으면 항상 실패한다.

import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { env } from "@/lib/env";

export const hasValidCronSecret = (req: NextRequest): boolean => {
  const secret = env.CRON_SECRET;
  const header = req.headers.get("authorization") ?? "";
  if (!secret || !header.startsWith("Bearer ")) return false;

  const token = Buffer.from(header.slice("Bearer ".length));
  const expected = Buffer.from(secret);
  // 길이가 다르면 timingSafeEqual이 throw하므로 먼저 비교한다
  return token.length === expected.length && timingSafeEqual(token, expected);
};
