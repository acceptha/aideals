// src/app/api/admin/images/import/route.ts
// 외부 라이선스 이미지를 Cloudinary로 복사하고 출처 메타데이터를 함께 반환한다.
// 외부 URL이 만료되거나 hotlinking이 차단되어도 우리 CDN에서 안정적으로 서빙되도록 한다.
//
// POST /api/admin/images/import
// Body: ImageImportRequest
// 응답: { data: ImageImportResult }

import { after, NextRequest, NextResponse } from "next/server";
import { withErrorHandler } from "@/lib/api/withErrorHandler";
import { AppError, ValidationError } from "@/lib/api/errors";
import { requireAdmin } from "@/lib/api/requireAdmin";
import { cloudinary } from "@/lib/cloudinary";
import { IMAGE_FOLDERS, isHttpUrl, isImageFolder, type ImageFolder } from "@/lib/domain";
import { triggerUnsplashDownload } from "@/lib/unsplash";
import { logger } from "@/lib/logger";
import type { ImageImportRequest } from "@/types/api";

const DEFAULT_FOLDER: ImageFolder = "styles";

// Cloudinary SDK의 `timeout` 옵션(ms). SDK는 이 값을 HTTP 요청의 소켓 무응답 제한으로
// 쓰며(기본 60초), 초과하면 요청을 끊고 `TimeoutError`(http_code 499)로 reject한다.
const CLOUDINARY_TIMEOUT_MS = 20_000;

export const POST = withErrorHandler(async (req: NextRequest) => {
  await requireAdmin();

  if (!cloudinary) {
    throw AppError.fromCode(
      "CLOUDINARY_NOT_CONFIGURED",
      "Cloudinary가 설정되지 않았습니다. 환경변수를 확인하세요.",
    );
  }

  const body = (await req.json().catch(() => null)) as ImageImportRequest | null;
  if (!body) {
    throw new ValidationError(
      "요청 본문이 비어있거나 JSON 형식이 아닙니다",
      "MISSING_REQUIRED_FIELD",
    );
  }

  const { imageUrl, sourceUrl, photographer, sourceName } = body;

  if (!imageUrl?.trim()) {
    throw new ValidationError("imageUrl이 필요합니다", "MISSING_REQUIRED_FIELD", {
      field: "imageUrl",
    });
  }
  if (!sourceUrl?.trim()) {
    throw new ValidationError("sourceUrl이 필요합니다", "MISSING_REQUIRED_FIELD", {
      field: "sourceUrl",
    });
  }
  if (!photographer?.trim()) {
    throw new ValidationError("photographer가 필요합니다", "MISSING_REQUIRED_FIELD", {
      field: "photographer",
    });
  }
  if (!sourceName?.trim()) {
    throw new ValidationError("sourceName이 필요합니다", "MISSING_REQUIRED_FIELD", {
      field: "sourceName",
    });
  }

  // imageUrl 형식 검증 — http(s) 만 허용 (file://, javascript: 등 차단)
  if (!isHttpUrl(imageUrl)) {
    throw new ValidationError(
      "imageUrl은 http(s) URL이어야 합니다",
      "INVALID_FILTER_VALUE",
      { field: "imageUrl" },
    );
  }

  const folder = body.folder ?? DEFAULT_FOLDER;
  if (!isImageFolder(folder)) {
    throw new ValidationError(
      `허용되지 않는 폴더입니다: ${folder}`,
      "UPLOAD_INVALID_FOLDER",
      { allowed: [...IMAGE_FOLDERS] },
    );
  }

  // Cloudinary가 외부 URL을 직접 fetch하여 저장 — 우리 서버는 메타데이터만 처리.
  let result;
  try {
    result = await cloudinary.uploader.upload(imageUrl, {
      folder: `aideals/${folder}`,
      resource_type: "image",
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
  const { downloadTracker } = body;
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
      licenseType: body.licenseType ?? null,
    },
  });
});
