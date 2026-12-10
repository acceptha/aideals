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

- `/api/products/:id/links`: 가장 오래된 `lastCheckedAt`이 6시간을 넘으면 응답에 `warning`(`PRICE_DATA_STALE`)이 붙는다. 크롤링은 하루 1회이고 크롤링되지 않는 플랫폼도 있어 현재는 대부분의 응답에 이 경고가 붙으므로(기준과 주기의 불일치는 정책 결정 사항), 서버는 이를 warn이 아니라 조회 info 로그의 `stale` 필드로만 기록한다

## 검색

| 메서드 | 경로 | 설명 | 쿼리 파라미터 |
|--------|------|------|---------------|
| GET | `/api/search` | 통합 검색 | `q` (검색어, 필수), `type` (celeb, brand, product) |

## 상태 확인

| 메서드 | 경로 | 인증 | 설명 |
|--------|------|------|------|
| GET | `/api/health` | 없음 (`Authorization: Bearer <CRON_SECRET>`이면 `migration` 추가) | DB·캐시 상태. 캐시되지 않는다 (`Cache-Control: no-store`) |

- 응답: `{ status, db, cache, timestamp }`. `db`는 `ok`/`down`, `cache`는 `ok`/`disabled`(Redis 미설정)/`circuit_open`(Redis 장애 감지로 30초간 건너뛰는 중), `timestamp`는 ISO 문자열
- `status`와 HTTP 상태: DB 정상이면 200이고 `status`는 `ok`(캐시가 `ok` 또는 `disabled`) 또는 `degraded`(캐시가 `circuit_open`). DB에 연결할 수 없거나 `SELECT 1`이 3초 안에 끝나지 않으면 **503**과 `status: "down"`, `db: "down"`
- **에러 포맷 예외**: 503일 때도 본문은 표준 에러 포맷(`{ status, code, message }`)이 아니라 위와 같은 형태다. 상태 코드와 무관하게 같은 필드를 읽을 수 있게 하기 위함이며, 이 응답의 `status`는 숫자가 아니라 문자열이다
- 공개 응답에는 에러 메시지·호스트·버전 같은 내부 정보를 넣지 않는다 (원인은 서버 로그 `context: "health"`)
- 유효한 `CRON_SECRET`을 보내면 `migration`(마지막으로 적용이 끝난 Prisma 마이그레이션 이름, `_prisma_migrations` 기준)이 추가된다. 배포 후 `prisma/migrations`의 최신 폴더명과 비교한다. 조회에 실패하거나 DB가 내려가 있으면 `null`이며, 이 조회의 실패가 200을 에러로 바꾸지 않는다
- `cache`는 Redis를 호출하지 않고 해당 함수 인스턴스의 서킷 상태만 읽는다. 인스턴스마다 값이 다를 수 있다

## 관리자 / 운영

| 메서드 | 경로 | 인증 | 설명 |
|--------|------|------|------|
| POST | `/api/admin/upload` | `Authorization: Bearer <CRON_SECRET>` 또는 관리자 세션 | 이미지 파일을 Cloudinary에 업로드 (multipart: `file`, `folder`, `tags`). JPEG·PNG·WebP·AVIF만 허용. 최대 10MB, 초과 시 413(`UPLOAD_FILE_TOO_LARGE`) |
| GET | `/api/admin/images/search` | 관리자 세션 | Unsplash 이미지 검색 (`q` 필수, `page` 최대 10000, `perPage` 최대 30). 키 미설정 시 503 |
| POST | `/api/admin/images/import` | 관리자 세션 | 외부 이미지 URL을 Cloudinary로 복사하고 출처 메타데이터 반환 (JSON: `imageUrl`, `sourceUrl`, `photographer`, `sourceName`, `licenseType?`, `folder?`, `downloadTracker?`). JPEG·PNG·WebP·AVIF만 허용 |
| GET | `/api/cron/crawl` | `Authorization: Bearer <CRON_SECRET>` | 가격 크롤링 (Vercel Cron 매일 00:00 UTC). 한 번에 20건·40초까지만 처리하고 나머지는 다음 실행으로 넘긴다. 응답: `{ status, total, success, failed, skipped, skippedByReason, haltedPlatforms, stoppedByTimeBudget, duration }`. `status`가 `ok`·`partial`·`empty`이면 200, 시도한 요청이 모두 실패한 `failed`이면 502(`SCRAPER_RUN_FAILED`, `details`에 같은 요약). Vercel Cron은 2xx가 아니어도 재시도하지 않는다. 상세는 `docs/crawler.md` > 실행 결과 |
| GET/POST | `/api/auth/[...nextauth]` | - | NextAuth.js (카카오/구글). 환경변수가 설정된 프로바이더만 활성 |

- 관리자 세션 API는 비로그인 시 401(`AUTH_REQUIRED`), 일반 사용자는 403(`AUTH_FORBIDDEN`)
- `/api/admin/upload`: `Content-Length`가 10MB(+multipart 여유 64KB)를 넘으면 본문을 읽지 않고 413을 반환한다. 헤더가 없으면 본문을 읽은 뒤 파일 크기로 검사한다. **Vercel은 4.5MB를 넘는 요청 본문을 함수 실행 전에 413(`FUNCTION_PAYLOAD_TOO_LARGE`)으로 거부하므로, 운영 환경의 실질 한도는 약 4.5MB이고 그때의 응답은 이 API의 에러 포맷이 아니다.** 코드의 10MB 한도는 로컬/자체 호스팅에서만 도달한다
- `/api/admin/upload`의 허용 형식은 JPEG·PNG·WebP·AVIF다 (SVG·GIF 불가). 선언된 `Content-Type`이 목록에 없으면 400(`UPLOAD_INVALID_TYPE`)이고, 목록에 있어도 **파일 앞부분 바이트(매직 넘버)로 판별한 실제 형식**이 이 넷이 아니면(예: `image/png`로 선언한 SVG·HTML, 빈 파일) 같은 400을 반환하며 Cloudinary를 호출하지 않는다. 이때 `details`는 `{ allowed, declared, detected }`다. 선언 타입과 실제 형식이 서로 달라도 둘 다 허용 형식이면 통과한다. 판별 로직은 `src/lib/api/imageSniff.ts`
- `/api/admin/upload`의 `tags`(쉼표 구분)는 20개, 각 100자까지다. 넘으면 400(`INVALID_FILTER_VALUE`, `details.field: "tags"`)
- `/api/admin/images/import`의 본문은 `src/lib/api/parseBody.ts`로 검증한다. JSON이 아니거나 객체가 아니면(배열·`null` 등) 400(`MISSING_REQUIRED_FIELD`), 필수 필드(`imageUrl`, `sourceUrl`, `photographer`, `sourceName`)가 없거나 공백이면 400(`MISSING_REQUIRED_FIELD`), 문자열이 아니거나 길이를 넘으면 400(`INVALID_FILTER_VALUE`)이고 `details.field`에 필드명이 담긴다. `imageUrl`·`sourceUrl`은 http(s) URL만 허용하며(`javascript:`·`data:`·`file:` 거부, 최대 2048자) 아니면 400(`INVALID_FILTER_VALUE`)이다. 길이 한도: `photographer` 200자, `sourceName` 100자, `licenseType` 50자, `downloadTracker` 2048자. `folder`가 허용값이 아니면 400(`UPLOAD_INVALID_FOLDER`). 문자열 값은 앞뒤 공백을 제거해 사용한다
- `/api/admin/upload`, `/api/admin/images/import` 모두 Cloudinary에 `allowed_formats: jpg, png, webp, avif`를 전달한다. Cloudinary가 판별한 형식이 목록에 없으면 업로드가 거부되어 502(`UPLOAD_FAILED`)가 된다. import는 원격 파일을 Cloudinary가 직접 가져오므로 형식 검사는 이 옵션이 전부다
- `/api/admin/upload`, `/api/admin/images/import`: Cloudinary 호출은 20초 동안 응답이 없으면 끊고 502(`UPLOAD_FAILED`)를 반환한다
- `/api/admin/images/search`: Unsplash 호출은 8초 제한이며, 시간 초과·네트워크 오류·Unsplash의 오류 응답 모두 502(`UNSPLASH_API_FAILED`)다
- `/api/admin/images/import`의 `downloadTracker`(Unsplash 다운로드 통계 보고)는 응답을 보낸 뒤 `after()`로 실행한다. 실패해도 응답에 영향이 없고 로그만 남는다
- 관리자 CRUD는 API가 아닌 Server Actions(`src/app/admin/actions.ts`)로 처리한다
- 목록 API의 정렬·페이지네이션은 DB에서 처리한다. 응답의 날짜 필드(`createdAt`, `lastCheckedAt`)는 ISO 문자열이다

- `/api/search`의 `q`는 앞뒤 공백을 제거하며 50자를 넘으면 400(`INVALID_FILTER_VALUE`)을 반환한다
