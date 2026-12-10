// src/app/api/search/route.ts
// GET /api/search — 통합 검색

import { NextRequest, NextResponse } from "next/server";
import { withErrorHandler } from "@/lib/api/withErrorHandler";
import { parseQueryParams } from "@/lib/api/parseQueryParams";
import { ValidationError } from "@/lib/api/errors";
import { searchAll } from "@/lib/data/search";
import { logger } from "@/lib/logger";
import type { SearchParams } from "@/types/api";

/** 검색어 최대 길이 — 긴 문자열로 ILIKE 풀스캔과 캐시 키를 부풀리는 요청을 막는다 */
const MAX_QUERY_LENGTH = 50;

export const GET = withErrorHandler(async (req: NextRequest) => {
  const start = Date.now();

  const params = parseQueryParams<SearchParams>(req, {
    q: { type: "string", required: true, maxLength: MAX_QUERY_LENGTH },
    type: { type: "string", enum: ["celeb", "brand", "product"] },
  });

  const query = params.q.trim();
  if (!query) {
    throw new ValidationError("검색어를 입력하세요", "MISSING_REQUIRED_FIELD", { field: "q" });
  }

  const results = await searchAll(query, params.type);

  logger.info("통합 검색", {
    context: "api:search",
    duration: Date.now() - start,
    data: { query, type: params.type, celebCount: results.celebStyles.length, productCount: results.products.length },
  });

  return NextResponse.json({ data: results });
});
