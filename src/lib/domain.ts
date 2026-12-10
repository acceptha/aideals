// src/lib/domain.ts
// 도메인 허용값과 표시 라벨 (성별, 시즌, 이미지 폴더).
// DB 컬럼은 String이므로, 쓰기 경로(관리자 액션·API)에서 이 목록으로 검증한다.

export const GENDERS = ["male", "female"] as const;
export type Gender = (typeof GENDERS)[number];

export const SEASONS = ["spring", "summer", "fall", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export const IMAGE_FOLDERS = ["styles", "products", "platforms", "categories"] as const;
export type ImageFolder = (typeof IMAGE_FOLDERS)[number];

// 라벨은 허용값 외의 레거시 값(unisex, all)도 표시할 수 있도록 string 키로 둔다
export const GENDER_LABEL: Record<string, string> = {
  male: "남성",
  female: "여성",
  unisex: "공용",
};

export const SEASON_LABEL: Record<string, string> = {
  spring: "봄",
  summer: "여름",
  fall: "가을",
  winter: "겨울",
  all: "사계절",
};

export const isGender = (value: string): value is Gender =>
  (GENDERS as readonly string[]).includes(value);

export const isSeason = (value: string): value is Season =>
  (SEASONS as readonly string[]).includes(value);

export const isImageFolder = (value: string): value is ImageFolder =>
  (IMAGE_FOLDERS as readonly string[]).includes(value);

/** http(s) URL만 허용한다 (javascript:, data: 등이 href로 렌더링되는 것을 막는다) */
export const isHttpUrl = (value: string): boolean => {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
};
