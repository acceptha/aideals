// src/lib/image.ts
// Cloudinary URL 변환 헬퍼 + next/image loader.
//
// DB에 저장된 base URL의 /upload/ 뒤에 변환 파라미터를 동적으로 삽입한다.
// Cloudinary URL이 아닌 경우(placehold.co 등) 원본을 그대로 반환한다.
//
// 사용법:
//   import { cloudinaryLoader, buildBlurUrl } from "@/lib/image";
//   <Image loader={cloudinaryLoader} src={style.imageUrl} ... />
//   const blurUrl = buildBlurUrl(style.imageUrl);

import type { ImageLoaderProps } from "next/image";

// ── 내부 헬퍼 ────────────────────────────────────

const CLOUDINARY_UPLOAD_SEGMENT = "/image/upload/";

function isCloudinaryUrl(url: string): boolean {
  return url.includes("res.cloudinary.com") && url.includes(CLOUDINARY_UPLOAD_SEGMENT);
}

function insertTransform(baseUrl: string, transform: string): string {
  const idx = baseUrl.indexOf(CLOUDINARY_UPLOAD_SEGMENT);
  if (idx === -1) return baseUrl;
  const insertPos = idx + CLOUDINARY_UPLOAD_SEGMENT.length;
  return baseUrl.slice(0, insertPos) + transform + "/" + baseUrl.slice(insertPos);
}

// ── Public API ───────────────────────────────────

/**
 * next/image의 loader prop으로 사용한다.
 * Cloudinary URL이면 width 기반 리사이즈 변환을 삽입하고,
 * 아닌 경우 Next.js 기본 최적화에 맡긴다.
 */
export function cloudinaryLoader({ src, width, quality }: ImageLoaderProps): string {
  if (!isCloudinaryUrl(src)) {
    // 이미 쿼리스트링이 있는 URL(Unsplash 등)은 &로 이어 붙인다
    return `${src}${src.includes("?") ? "&" : "?"}w=${width}`;
  }

  const transform = [
    `w_${width}`,
    "c_limit",
    "f_auto",
    `q_${quality ?? "auto"}`,
  ].join(",");

  return insertTransform(src, transform);
}

/**
 * blur placeholder용 저품질 URL을 생성한다.
 * Cloudinary URL이 아니면 undefined를 반환한다.
 */
export function buildBlurUrl(baseUrl: string): string | undefined {
  if (!isCloudinaryUrl(baseUrl)) return undefined;
  const transform = "w_20,h_20,c_fill,f_auto,q_10,e_blur:1000";
  return insertTransform(baseUrl, transform);
}
