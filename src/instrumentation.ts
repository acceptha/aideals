// src/instrumentation.ts
// Next.js 서버 에러 훅. Server Component 렌더링·Route Handler·Server Action에서
// 잡히지 않은 에러를 구조화 로그로 남긴다 (withErrorHandler가 처리한 에러는 여기로 오지 않는다).
//
// digest는 error.tsx 화면에 표시되는 "오류 코드"와 같은 값이므로, 사용자 제보와 로그를 대조할 수 있다.
// logger는 Node 전용 모듈에 의존하지 않으므로 Node·Edge 런타임 모두에서 동작한다 (런타임 분기 불필요).
// 상세 규칙: PROJECT_RULES.md > 8. 로깅 / 모니터링 규칙

import type { Instrumentation } from "next";
import { logger } from "@/lib/logger";

const getDigest = (error: unknown): string | undefined => {
  if (typeof error !== "object" || error === null || !("digest" in error)) return undefined;
  return typeof error.digest === "string" ? error.digest : undefined;
};

export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  logger.error("요청 처리 중 에러", {
    context: "onRequestError",
    data: {
      method: request.method,
      // request.path에는 쿼리스트링이 포함된다. 검색어 등이 남지 않게 경로만 기록한다 (헤더도 기록하지 않는다)
      path: request.path.split("?")[0],
      routePath: context.routePath,
      routeType: context.routeType,
      renderSource: context.renderSource,
      digest: getDigest(error),
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    },
  });
};
