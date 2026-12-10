// src/app/api/styles/route.ts
// GET /api/styles — 스타일 목록 (필터 + 정렬 + 페이지네이션)
// sort 미지정 시 현재 계절 우선 정렬.

import { NextRequest, NextResponse } from "next/server";
import { withErrorHandler } from "@/lib/api/withErrorHandler";
import { parseQueryParams } from "@/lib/api/parseQueryParams";
import { getStylesPage } from "@/lib/data/styles";
import { GENDERS } from "@/lib/domain";
import { logger } from "@/lib/logger";
import type { GetStylesParams } from "@/types/api";

export const GET = withErrorHandler(async (req: NextRequest) => {
  const start = Date.now();

  const params = parseQueryParams<GetStylesParams>(req, {
    categoryId: { type: "string" },
    gender: { type: "string", enum: [...GENDERS] },
    color: { type: "string" },
    page: { type: "number", default: 1, min: 1 },
    limit: { type: "number", default: 20, min: 1, max: 100 },
    sort: { type: "string", enum: ["createdAt_desc", "celebName_asc"] },
  });

  const { styles, total } = await getStylesPage(params);

  logger.info("스타일 목록 조회", {
    context: "api:styles",
    duration: Date.now() - start,
    data: { total, page: params.page },
  });

  return NextResponse.json({
    data: styles,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.ceil(total / params.limit),
    },
  });
});
