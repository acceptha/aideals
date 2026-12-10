// src/lib/api/withErrorHandler.ts
// API Route 에러 처리 래퍼
// AppError → { status, code, message, details? } 응답
// 나머지 → 500 INTERNAL_SERVER_ERROR

import { NextRequest, NextResponse } from "next/server";
import { AppError } from "./errors";
import { logger } from "../logger";

export interface RouteContext {
  params: Promise<Record<string, string>>;
}

type RouteHandler = (
  req: NextRequest,
  ctx: RouteContext,
) => Promise<NextResponse>;

export const withErrorHandler =
  (handler: RouteHandler): RouteHandler =>
  async (req: NextRequest, ctx: RouteContext): Promise<NextResponse> => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      // 어느 라우트에서 난 에러인지 추적할 수 있도록 method와 path를 남긴다.
      // 쿼리스트링에는 검색어 등이 들어가므로 pathname만 기록한다.
      const request = { method: req.method, path: req.nextUrl.pathname };

      if (err instanceof AppError) {
        const data = {
          ...request,
          status: err.statusCode,
          code: err.code,
          details: err.details,
        };

        if (err.statusCode >= 500) {
          logger.error(err.message, {
            context: "withErrorHandler",
            data: { ...data, stack: err.stack },
          });
        } else {
          logger.warn(err.message, { context: "withErrorHandler", data });
        }

        return NextResponse.json(
          {
            status: err.statusCode,
            code: err.code,
            message: err.message,
            ...(err.details && { details: err.details }),
          },
          { status: err.statusCode },
        );
      }

      logger.error("예상치 못한 에러", {
        context: "withErrorHandler",
        data: {
          ...request,
          status: 500,
          code: "INTERNAL_SERVER_ERROR",
          error: err instanceof Error ? err.message : String(err),
          stack: err instanceof Error ? err.stack : undefined,
        },
      });
      return NextResponse.json(
        {
          status: 500,
          code: "INTERNAL_SERVER_ERROR",
          message: "서버 내부 오류가 발생했습니다",
        },
        { status: 500 },
      );
    }
  };
