// src/lib/api/imageSniff.ts
// 업로드 파일의 앞부분 바이트(매직 넘버)로 실제 이미지 형식을 판별한다.
// 클라이언트가 선언한 Content-Type(file.type)은 신뢰할 수 없으므로,
// image/png로 선언한 SVG·HTML 같은 파일을 걸러내는 데 쓴다.
//
// 판별 대상은 업로드 API가 받는 형식뿐이다 (JPEG, PNG, WebP, AVIF).
// SVG·GIF·HEIC 등 그 외는 모두 null이다.

export type SniffedImageType = "image/jpeg" | "image/png" | "image/webp" | "image/avif";

/** 판별에 필요한 최대 바이트 수 (AVIF의 ftyp 박스 호환 브랜드 목록까지 포함) */
export const IMAGE_SNIFF_BYTES = 64;

/** MIME 타입 → Cloudinary `allowed_formats`에 쓰는 형식 이름 */
export const CLOUDINARY_FORMAT: Record<SniffedImageType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const AVIF_BRANDS = new Set(["avif", "avis"]);
/** major brand가 이 값이면 호환 브랜드 목록에 avif가 있는지 확인한다 (HEIF 컨테이너 공통 브랜드) */
const HEIF_GENERIC_BRANDS = new Set(["mif1", "msf1"]);

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0): boolean =>
  bytes.length >= offset + signature.length &&
  signature.every((byte, i) => bytes[offset + i] === byte);

const ascii = (bytes: Uint8Array, start: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(start, start + length));

/**
 * ISO BMFF `ftyp` 박스로 AVIF인지 판별한다.
 * 구조: [size u32][`ftyp`][major brand 4][minor version 4][compatible brands 4 × n]
 */
const isAvif = (bytes: Uint8Array): boolean => {
  if (bytes.length < 12 || ascii(bytes, 4, 4) !== "ftyp") return false;

  const majorBrand = ascii(bytes, 8, 4);
  if (AVIF_BRANDS.has(majorBrand)) return true;
  if (!HEIF_GENERIC_BRANDS.has(majorBrand)) return false;

  const boxSize = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  const end = Math.min(boxSize, bytes.length);
  for (let offset = 16; offset + 4 <= end; offset += 4) {
    if (AVIF_BRANDS.has(ascii(bytes, offset, 4))) return true;
  }
  return false;
};

/**
 * 파일 앞부분 바이트에서 이미지 형식을 판별한다. 알 수 없으면 null.
 * `bytes`는 파일의 처음 IMAGE_SNIFF_BYTES 바이트면 충분하다.
 */
export const detectImageType = (bytes: Uint8Array): SniffedImageType | null => {
  // JPEG: SOI(FF D8) + 다음 마커의 시작(FF)
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";

  if (startsWith(bytes, PNG_SIGNATURE)) return "image/png";

  // WebP: "RIFF" [size u32] "WEBP"
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return "image/webp";
  }

  if (isAvif(bytes)) return "image/avif";

  return null;
};
