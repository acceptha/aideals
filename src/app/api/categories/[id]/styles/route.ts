// src/app/api/categories/[id]/styles/route.ts
// GET /api/categories/:id/styles — 특정 카테고리의 셀럽 스타일 목록

import { NextRequest, NextResponse } from "next/server";
import { withErrorHandler, type RouteContext } from "@/lib/api/withErrorHandler";
import { MAX_PAGE, parseQueryParams } from "@/lib/api/parseQueryParams";
import { NotFoundError } from "@/lib/api/errors";
import { getCategoryById } from "@/lib/data/categories";
import { getStylesPage } from "@/lib/data/styles";
import { GENDERS } from "@/lib/domain";
import { logger } from "@/lib/logger";
import { buildPagination } from "@/utils/pagination";
import type { GetCategoryStylesParams } from "@/types/api";

export const GET = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const start = Date.now();
  const { id } = await ctx.params;

  // 카테고리 확인과 스타일 조회는 서로 독립이라 동시에 보낸다
  const categoryPromise = getCategoryById(id);

  let params: GetCategoryStylesParams;
  try {
    params = parseQueryParams<GetCategoryStylesParams>(req, {
      gender: { type: "string", enum: [...GENDERS] },
      color: { type: "string" },
      page: { type: "number", default: 1, min: 1, max: MAX_PAGE, integer: true },
      limit: { type: "number", default: 20, min: 1, max: 100, integer: true },
    });
  } catch (err) {
    // 없는 카테고리는 쿼리 검증 오류보다 404가 우선한다 (순차 조회하던 때와 같은 응답)
    if (!(await categoryPromise)) {
      throw new NotFoundError("카테고리", "CATEGORY_NOT_FOUND");
    }
    throw err;
  }

  // 없는 카테고리면 스타일 조회는 빈 결과를 돌려줄 뿐 실패하지 않는다
  const [category, stylesPage] = await Promise.all([
    categoryPromise,
    getStylesPage({ ...params, categoryId: id }),
  ]);
  if (!category) {
    throw new NotFoundError("카테고리", "CATEGORY_NOT_FOUND");
  }
  const { styles, total } = stylesPage;

  logger.info("카테고리별 스타일 조회", {
    context: "api:categories:styles",
    duration: Date.now() - start,
    data: { categoryId: id, total },
  });

  return NextResponse.json({
    data: styles,
    pagination: buildPagination(params.page, params.limit, total),
  });
});
