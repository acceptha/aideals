// src/lib/api/imageSniff.test.ts
import { describe, it, expect } from "vitest";
import { CLOUDINARY_FORMAT, IMAGE_SNIFF_BYTES, detectImageType } from "./imageSniff";

const ascii = (text: string): number[] => [...text].map((ch) => ch.charCodeAt(0));
const bytes = (...parts: number[][]): Uint8Array => Uint8Array.from(parts.flat());
const u32 = (value: number): number[] => [
  (value >>> 24) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 8) & 0xff,
  value & 0xff,
];

/** ISO BMFF ftyp 박스: [size][ftyp][major][minor version][compatible brands...] */
const ftyp = (major: string, compatible: string[] = []): Uint8Array => {
  const size = 16 + compatible.length * 4;
  return bytes(u32(size), ascii("ftyp"), ascii(major), u32(0), ...compatible.map(ascii));
};

describe("detectImageType", () => {
  describe("허용 형식", () => {
    it("JPEG(JFIF) 시그니처를 판별한다", () => {
      const jfif = bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], ascii("JFIF"), [0x00]);

      expect(detectImageType(jfif)).toBe("image/jpeg");
    });

    it("JPEG(EXIF) 시그니처를 판별한다", () => {
      const exif = bytes([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x18], ascii("Exif"), [0x00, 0x00]);

      expect(detectImageType(exif)).toBe("image/jpeg");
    });

    it("PNG 시그니처를 판별한다", () => {
      const png = bytes(
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        u32(13),
        ascii("IHDR"),
      );

      expect(detectImageType(png)).toBe("image/png");
    });

    it("WebP(RIFF 컨테이너) 시그니처를 판별한다", () => {
      const webp = bytes(ascii("RIFF"), [0x24, 0x00, 0x00, 0x00], ascii("WEBP"), ascii("VP8 "));

      expect(detectImageType(webp)).toBe("image/webp");
    });

    it("major brand가 avif인 AVIF를 판별한다", () => {
      expect(detectImageType(ftyp("avif", ["mif1", "miaf"]))).toBe("image/avif");
    });

    it("major brand가 avis인 AVIF 시퀀스를 판별한다", () => {
      expect(detectImageType(ftyp("avis", ["msf1"]))).toBe("image/avif");
    });

    it("major brand가 mif1이어도 호환 브랜드에 avif가 있으면 AVIF로 판별한다", () => {
      expect(detectImageType(ftyp("mif1", ["miaf", "avif"]))).toBe("image/avif");
    });
  });

  describe("거부 대상", () => {
    it("SVG는 null이다", () => {
      const svg = bytes(ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));

      expect(detectImageType(svg)).toBeNull();
    });

    it("XML 선언으로 시작하는 SVG도 null이다", () => {
      expect(detectImageType(bytes(ascii('<?xml version="1.0"?><svg></svg>')))).toBeNull();
    });

    it("HTML은 null이다", () => {
      expect(detectImageType(bytes(ascii("<!DOCTYPE html><html><body></body></html>")))).toBeNull();
    });

    it("GIF는 허용 형식이 아니므로 null이다", () => {
      expect(detectImageType(bytes(ascii("GIF89a"), [0x01, 0x00, 0x01, 0x00]))).toBeNull();
    });

    it("HEIC(ftyp heic, 호환 브랜드에 avif 없음)는 null이다", () => {
      expect(detectImageType(ftyp("heic", ["mif1", "heic"]))).toBeNull();
      expect(detectImageType(ftyp("mif1", ["heic"]))).toBeNull();
    });

    it("MP4(ftyp isom)는 null이다", () => {
      expect(detectImageType(ftyp("isom", ["isom", "iso2", "mp41"]))).toBeNull();
    });

    it("RIFF 컨테이너라도 WEBP가 아니면(WAV) null이다", () => {
      const wav = bytes(ascii("RIFF"), [0x24, 0x00, 0x00, 0x00], ascii("WAVE"));

      expect(detectImageType(wav)).toBeNull();
    });

    it("ftyp 박스 크기 밖에 있는 avif 문자열은 호환 브랜드로 보지 않는다", () => {
      // 박스 크기 16(호환 브랜드 없음) 뒤에 avif가 이어지는 경우
      const data = bytes(u32(16), ascii("ftyp"), ascii("mif1"), u32(0), ascii("avif"));

      expect(detectImageType(data)).toBeNull();
    });

    it("빈 파일은 null이다", () => {
      expect(detectImageType(new Uint8Array(0))).toBeNull();
    });

    it("시그니처가 중간에 잘린 파일은 null이다", () => {
      expect(detectImageType(bytes([0xff, 0xd8]))).toBeNull();
      expect(detectImageType(bytes([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
      expect(detectImageType(bytes(ascii("RIFF"), [0, 0, 0, 0]))).toBeNull();
    });

    it("0으로만 채워진 파일은 null이다", () => {
      expect(detectImageType(new Uint8Array(IMAGE_SNIFF_BYTES))).toBeNull();
    });

    it("시그니처가 파일 맨 앞이 아니면 null이다", () => {
      expect(detectImageType(bytes([0x00], [0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    });
  });

  it("버퍼의 일부만 가리키는 뷰(byteOffset > 0)에서도 판별한다", () => {
    const avif = ftyp("mif1", ["avif"]);
    const padded = new Uint8Array(avif.length + 8);
    padded.set(avif, 8);

    expect(detectImageType(padded.subarray(8))).toBe("image/avif");
  });
});

describe("CLOUDINARY_FORMAT", () => {
  it("허용 MIME 타입을 Cloudinary 형식 이름으로 매핑한다", () => {
    expect(CLOUDINARY_FORMAT).toEqual({
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/avif": "avif",
    });
  });
});
