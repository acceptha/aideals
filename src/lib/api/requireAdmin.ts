// src/lib/api/requireAdmin.ts
// 관리자 API Route 공용 인증. 세션이 없거나 admin이 아니면 AppError를 throw한다.

import type { Session } from "next-auth";
import { auth } from "@/lib/auth";
import { AppError } from "./errors";

export const requireAdmin = async (): Promise<Session> => {
  const session = await auth();
  if (!session) {
    throw AppError.fromCode("AUTH_REQUIRED", "로그인이 필요합니다");
  }
  if (session.user.role !== "admin") {
    throw AppError.fromCode("AUTH_FORBIDDEN", "관리자 권한이 필요합니다");
  }
  return session;
};
