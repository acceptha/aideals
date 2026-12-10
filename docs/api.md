# API 엔드포인트 상세

> API Route 작업 시 이 문서를 참조한다.
> API 패턴(withErrorHandler, 응답 포맷 등)은 `CLAUDE.md`의 코드 패턴 가이드 섹션 참조.
> 쿼리 파라미터는 각 라우트의 `parseQueryParams` 규칙이 원본이다. 규칙에 없는 값은 400(`INVALID_FILTER_VALUE` 등)으로 거부된다.
> `page`·`limit`·`perPage`는 정수만 허용한다. 소수(`1.5`)·`Infinity`·범위 밖 값은 400(`page`/`limit`은 `INVALID_PAGINATION`, `perPage`는 `INVALID_FILTER_VALUE`)이고, 빈 값(`page=`)은 보내지 않은 것으로 보고 기본값을 쓴다. `page` 최대는 10000이다.

---

## 카테고리

| 메서드 | 경로 | 설명 | 쿼리 파라미터 |
|--------|------|------|---------------|
| GET | `/api/categories` | 카테고리 목록 (대분류 6개) | - |
| GET | `/api/categories/:id/styles` | 특정 카테고리의 셀럽 스타일 목록 | `gender` (male, female), `color`, `page` (기본 1, 최대 10000), `limit` (기본 20, 최대 100) |

## 셀럽 스타일

| 메서드 | 경로 | 설명 | 쿼리 파라미터 |
|--------|------|------|---------------|
| GET | `/api/styles` | 스타일 목록 (필터링). `sort` 미지정 시 현재 계절 우선 → 최신순 | `categoryId`, `gender` (male, female), `color` (쉼표 구분, 하나라도 포함하면 매칭), `page` (기본 1, 최대 10000), `limit` (기본 20, 최대 100), `sort` (createdAt_desc: 최신순, celebName_asc: 셀럽명순) |
| GET | `/api/styles/:id` | 스타일 상세 정보 | - |
| GET | `/api/styles/:id/products` | 해당 스타일의 유사 상품 목록 | `sort` (price, brand, similarity) |

## 상품

| 메서드 | 경로 | 설명 | 쿼리 파라미터 |
|--------|------|------|---------------|
| GET | `/api/products/:id` | 상품 상세 정보 | - |
| GET | `/api/products/:id/links` | 구매 가능 플랫폼 목록 | `sort` (price) |

## 검색

| 메서드 | 경로 | 설명 | 쿼리 파라미터 |
|--------|------|------|---------------|
| GET | `/api/search` | 통합 검색 | `q` (검색어, 필수), `type` (celeb, brand, product) |

## 관리자 / 운영

| 메서드 | 경로 | 인증 | 설명 |
|--------|------|------|------|
| POST | `/api/admin/upload` | `Authorization: Bearer <CRON_SECRET>` 또는 관리자 세션 | 이미지 파일을 Cloudinary에 업로드 (multipart: `file`, `folder`, `tags`). 최대 10MB, 초과 시 413(`UPLOAD_FILE_TOO_LARGE`) |
| GET | `/api/admin/images/search` | 관리자 세션 | Unsplash 이미지 검색 (`q` 필수, `page` 최대 10000, `perPage` 최대 30). 키 미설정 시 503 |
| POST | `/api/admin/images/import` | 관리자 세션 | 외부 이미지 URL을 Cloudinary로 복사하고 출처 메타데이터 반환 (JSON: `imageUrl`, `sourceUrl`, `photographer`, `sourceName`, `licenseType?`, `folder?`, `downloadTracker?`) |
| GET | `/api/cron/crawl` | `Authorization: Bearer <CRON_SECRET>` | 가격 크롤링 (Vercel Cron 매일 00:00 UTC). 한 번에 20건·40초까지만 처리하고 나머지는 다음 실행으로 넘긴다. 상세는 `docs/crawler.md` |
| GET/POST | `/api/auth/[...nextauth]` | - | NextAuth.js (카카오/구글). 환경변수가 설정된 프로바이더만 활성 |

- 관리자 세션 API는 비로그인 시 401(`AUTH_REQUIRED`), 일반 사용자는 403(`AUTH_FORBIDDEN`)
- `/api/admin/upload`: `Content-Length`가 10MB(+multipart 여유 64KB)를 넘으면 본문을 읽지 않고 413을 반환한다. 헤더가 없으면 본문을 읽은 뒤 파일 크기로 검사한다. **Vercel은 4.5MB를 넘는 요청 본문을 함수 실행 전에 413(`FUNCTION_PAYLOAD_TOO_LARGE`)으로 거부하므로, 운영 환경의 실질 한도는 약 4.5MB이고 그때의 응답은 이 API의 에러 포맷이 아니다.** 코드의 10MB 한도는 로컬/자체 호스팅에서만 도달한다
- `/api/admin/upload`, `/api/admin/images/import`: Cloudinary 호출은 20초 동안 응답이 없으면 끊고 502(`UPLOAD_FAILED`)를 반환한다
- `/api/admin/images/search`: Unsplash 호출은 8초 제한이며, 시간 초과·네트워크 오류·Unsplash의 오류 응답 모두 502(`UNSPLASH_API_FAILED`)다
- `/api/admin/images/import`의 `downloadTracker`(Unsplash 다운로드 통계 보고)는 응답을 보낸 뒤 `after()`로 실행한다. 실패해도 응답에 영향이 없고 로그만 남는다
- 관리자 CRUD는 API가 아닌 Server Actions(`src/app/admin/actions.ts`)로 처리한다
- 목록 API의 정렬·페이지네이션은 DB에서 처리한다. 응답의 날짜 필드(`createdAt`, `lastCheckedAt`)는 ISO 문자열이다

- `/api/search`의 `q`는 앞뒤 공백을 제거하며 50자를 넘으면 400(`INVALID_FILTER_VALUE`)을 반환한다
