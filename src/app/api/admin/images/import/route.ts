// src/app/api/admin/images/import/route.ts
// 외부 라이선스 이미지를 Cloudinary로 복사하고 출처 메타데이터를 함께 반환한다.
// 외부 URL이 만료되거나 hotlinking이 차단되어도 우리 CDN에서 안정적으로 서빙되도록 한다.
//
// POST /api/admin/images/import
// Body: ImageImportRequest (JSON) — 필드는 parseBody 리더로 타입·길이·URL 형식을 검증한다
// 응답: { data: ImageImportResult }

import { after, NextRequest, NextResponse } from "next/server";
import { withErrorHandler } from "@/lib/api/withErrorHandler";
import { AppError } from "@/lib/api/errors";
import { CLOUDINARY_FORMAT } from "@/lib/api/imageSniff";
import {
  oneOf,
  optionalString,
  parseJsonBody,
  requiredHttpUrl,
  requiredString,
} from "@/lib/api/parseBody";
import { requireAdmin } from "@/lib/api/requireAdmin";
import { cloudinary } from "@/lib/cloudinary";
import { IMAGE_FOLDERS, type ImageFolder } from "@/lib/domain";
import { triggerUnsplashDownload } from "@/lib/unsplash";
import { logger } from "@/lib/logger";

const DEFAULT_FOLDER: ImageFolder = "styles";

// Cloudinary SDK의 `timeout` 옵션(ms). SDK는 이 값을 HTTP 요청의 소켓 무응답 제한으로
// 쓰며(기본 60초), 초과하면 요청을 끊고 `TimeoutError`(http_code 499)로 reject한다.
const CLOUDINARY_TIMEOUT_MS = 20_000;

// Cloudinary `allowed_formats` — /api/admin/upload와 같은 형식만 받는다.
// 원격 파일은 우리 서버를 거치지 않으므로(Cloudinary가 직접 fetch) 형식 검사는 Cloudinary에 맡긴다.
// 목록에 없는 형식(SVG, GIF 등)이면 Cloudinary가 업로드를 거부한다.
const ALLOWED_FORMATS = Object.values(CLOUDINARY_FORMAT);

// 문자열 필드 최대 길이. sourceName은 Cloudinary 태그로도 쓰인다 (태그 한도 255자).
const MAX_PHOTOGRAPHER_LENGTH = 200;
const MAX_SOURCE_NAME_LENGTH = 100;
const MAX_LICENSE_TYPE_LENGTH = 50;
const MAX_DOWNLOAD_TRACKER_LENGTH = 2048;

export const POST = withErrorHandler(async (req: NextRequest) => {
  await requireAdmin();

  if (!cloudinary) {
    throw AppError.fromCode(
      "CLOUDINARY_NOT_CONFIGURED",
      "Cloudinary가 설정되지 않았습니다. 환경변수를 확인하세요.",
    );
  }

  const body = await parseJsonBody(req);

  // imageUrl·sourceUrl은 http(s)만 허용한다 (file://, javascript: 등 차단).
  // sourceUrl은 스타일 상세에 링크로 노출되는 값이다.
  const imageUrl = requiredHttpUrl(body, "imageUrl");
  const sourceUrl = requiredHttpUrl(body, "sourceUrl");
  const photographer = requiredString(body, "photographer", {
    maxLength: MAX_PHOTOGRAPHER_LENGTH,
  });
  const sourceName = requiredString(body, "sourceName", { maxLength: MAX_SOURCE_NAME_LENGTH });
  const licenseType = optionalString(body, "licenseType", { maxLength: MAX_LICENSE_TYPE_LENGTH });
  // 호스트 검증은 triggerUnsplashDownload가 한다 (Unsplash API 호스트만 호출)
  const downloadTracker = optionalString(body, "downloadTracker", {
    maxLength: MAX_DOWNLOAD_TRACKER_LENGTH,
  });
  const folder = oneOf<ImageFolder>(body, "folder", IMAGE_FOLDERS, {
    fallback: DEFAULT_FOLDER,
    code: "UPLOAD_INVALID_FOLDER",
  });

  // Cloudinary가 외부 URL을 직접 fetch하여 저장 — 우리 서버는 메타데이터만 처리.
  let result;
  try {
    result = await cloudinary.uploader.upload(imageUrl, {
      folder: `aideals/${folder}`,
      resource_type: "image",
      allowed_formats: ALLOWED_FORMATS,
      overwrite: false,
      unique_filename: true,
      timeout: CLOUDINARY_TIMEOUT_MS,
      tags: ["imported", sourceName.toLowerCase()],
      context: {
        photographer,
        source_url: sourceUrl,
        source_name: sourceName,
      },
    });
  } catch (err) {
    logger.error("외부 이미지 Cloudinary 복사 실패", {
      context: "images/import",
      data: {
        imageUrl,
        sourceName,
        error: err instanceof Error ? err.message : String(err),
      },
    });
    throw AppError.fromCode(
      "UPLOAD_FAILED",
      "이미지를 Cloudinary로 복사하지 못했습니다",
    );
  }

  // Unsplash 가이드라인: 사용 시 download_location에 통계 트리거.
  // 통계 보고일 뿐이므로 응답을 보낸 뒤(after) 실행한다 — 응답을 늦추거나 실패시키지 않는다.
  if (downloadTracker) {
    after(async () => {
      try {
        await triggerUnsplashDownload(downloadTracker);
      } catch (err) {
        logger.warn("Unsplash 다운로드 트리거 실패", {
          context: "images/import",
          data: { error: err instanceof Error ? err.message : String(err) },
        });
      }
    });
  }

  logger.info("외부 이미지 import 완료", {
    context: "images/import",
    data: {
      publicId: result.public_id,
      sourceName,
      folder,
    },
  });

  return NextResponse.json({
    data: {
      cloudinaryUrl: result.secure_url,
      publicId: result.public_id,
      width: result.width,
      height: result.height,
      photographer,
      sourceUrl,
      sourceName,
      licenseType: licenseType ?? null,
    },
  });
});
