// src/app/api/admin/upload/route.ts
// 이미지 업로드 API — 파일을 Cloudinary에 업로드하고 base URL을 반환한다.
//
// POST /api/admin/upload
// 인증: Authorization: Bearer <CRON_SECRET> 또는 관리자 세션
// Body: multipart/form-data { file: File, folder?: string, tags?: string }
//
// 응답: { data: { url, publicId, width, height, format, bytes } }
//
// 메모리: req.formData()는 요청 본문 전체를 메모리에 올린다 (요청 자체는 스트리밍되지 않는다).
// 그래서 본문을 읽기 전에 Content-Length로 먼저 거르고, 읽은 뒤에는
// file.stream() → Readable.fromWeb() → upload_stream으로 넘겨
// ArrayBuffer/Buffer/base64로의 "추가" 복사만 피한다.

import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { withErrorHandler } from "@/lib/api/withErrorHandler";
import { AppError, ValidationError } from "@/lib/api/errors";
import { hasValidCronSecret } from "@/lib/api/cronAuth";
import { requireAdmin } from "@/lib/api/requireAdmin";
import { cloudinary } from "@/lib/cloudinary";
import { IMAGE_FOLDERS, isImageFolder } from "@/lib/domain";
import { logger } from "@/lib/logger";
import type { UploadApiResponse, UploadApiErrorResponse } from "cloudinary";

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

// 주의: Vercel은 함수 요청 본문이 4.5MB를 넘으면 함수 실행 전에 413(FUNCTION_PAYLOAD_TOO_LARGE)로
// 거부한다. 따라서 Vercel 운영 환경에서는 이 10MB 한도에 도달할 수 없고 실질 한도는 약 4.5MB다.
// 한도를 낮출지, 클라이언트 → Cloudinary 직접(서명) 업로드로 바꿀지는 소유자 결정 사항이다.
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

// multipart 경계·파트 헤더·folder/tags 필드 몫으로 Content-Length에 허용하는 여유분
const MULTIPART_OVERHEAD_ALLOWANCE = 64 * 1024;
const MAX_BODY_SIZE = MAX_FILE_SIZE + MULTIPART_OVERHEAD_ALLOWANCE;

// Cloudinary SDK의 `timeout` 옵션(ms). SDK는 이 값을 HTTP 요청의 소켓 무응답 제한으로
// 쓰며(기본 60초), 초과하면 요청을 끊고 콜백에 `TimeoutError`(http_code 499)를 넘긴다.
const CLOUDINARY_TIMEOUT_MS = 20_000;

export const POST = withErrorHandler(async (req: NextRequest) => {
  // 운영 스크립트(Bearer CRON_SECRET) 또는 로그인한 관리자만 허용
  if (!hasValidCronSecret(req)) await requireAdmin();

  if (!cloudinary) {
    throw AppError.fromCode(
      "CLOUDINARY_NOT_CONFIGURED",
      "Cloudinary가 설정되지 않았습니다. 환경변수를 확인하세요.",
    );
  }

  // 본문을 메모리에 올리기 전에 선언된 크기로 먼저 거른다.
  // Content-Length가 없거나(chunked) 숫자가 아니면 아래의 file.size 검사가 처리한다.
  const declaredBytes = Number(req.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declaredBytes) && declaredBytes > MAX_BODY_SIZE) {
    throw new ValidationError(
      `파일 크기가 ${MAX_FILE_SIZE / 1024 / 1024}MB를 초과합니다`,
      "UPLOAD_FILE_TOO_LARGE",
      { maxBytes: MAX_FILE_SIZE, declaredBytes },
    );
  }

  const formData = await req.formData();
  const file = formData.get("file");

  if (!file || !(file instanceof File)) {
    throw new ValidationError(
      "파일이 첨부되지 않았습니다",
      "UPLOAD_NO_FILE",
    );
  }

  if (!ALLOWED_TYPES.has(file.type)) {
    throw new ValidationError(
      `허용되지 않는 파일 형식입니다: ${file.type}`,
      "UPLOAD_INVALID_TYPE",
      { allowed: [...ALLOWED_TYPES] },
    );
  }

  if (file.size > MAX_FILE_SIZE) {
    throw new ValidationError(
      `파일 크기가 ${MAX_FILE_SIZE / 1024 / 1024}MB를 초과합니다`,
      "UPLOAD_FILE_TOO_LARGE",
      { maxBytes: MAX_FILE_SIZE, actualBytes: file.size },
    );
  }

  const folder = formData.get("folder")?.toString() ?? "styles";
  if (!isImageFolder(folder)) {
    throw new ValidationError(
      `허용되지 않는 폴더입니다: ${folder}`,
      "UPLOAD_INVALID_FOLDER",
      { allowed: [...IMAGE_FOLDERS] },
    );
  }

  const tagsRaw = formData.get("tags")?.toString();
  const tags = tagsRaw ? tagsRaw.split(",").map((t) => t.trim()).filter(Boolean) : [];

  // --- Cloudinary로는 스트림으로 전송: ArrayBuffer/Buffer/base64 추가 복사 없음 ---
  // file.stream() → Web ReadableStream
  // Readable.fromWeb() → Node.js Readable
  // pipe(upload_stream) → Cloudinary Writable
  const result = await new Promise<UploadApiResponse>((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    // Web ReadableStream → Node.js Readable 변환
    const nodeReadable = Readable.fromWeb(
      file.stream() as import("node:stream/web").ReadableStream,
    );

    const uploadStream = cloudinary!.uploader.upload_stream(
      {
        folder: `aideals/${folder}`,
        tags,
        resource_type: "image",
        overwrite: false,
        unique_filename: true,
        timeout: CLOUDINARY_TIMEOUT_MS,
      },
      (error: UploadApiErrorResponse | undefined, res: UploadApiResponse | undefined) => {
        if (error || !res) {
          nodeReadable.destroy();
          logger.error("Cloudinary 업로드 실패", {
            context: "upload",
            data: { error: error?.message ?? "Unknown error" },
          });
          return fail(
            AppError.fromCode("UPLOAD_FAILED", "이미지 업로드에 실패했습니다"),
          );
        }
        settled = true;
        resolve(res);
      },
    );

    nodeReadable.on("error", (err) => {
      uploadStream.destroy();
      logger.error("스트림 읽기 실패", {
        context: "upload",
        data: { error: err.message },
      });
      fail(AppError.fromCode("UPLOAD_FAILED", "파일 스트림 읽기에 실패했습니다"));
    });
    nodeReadable.pipe(uploadStream);
  });

  logger.info("이미지 업로드 완료", {
    context: "upload",
    data: {
      publicId: result.public_id,
      folder,
      bytes: result.bytes,
      format: result.format,
    },
  });

  return NextResponse.json({
    data: {
      url: result.secure_url,
      publicId: result.public_id,
      width: result.width,
      height: result.height,
      format: result.format,
      bytes: result.bytes,
    },
  });
});
