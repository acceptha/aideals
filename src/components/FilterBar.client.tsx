"use client";

// 필터 상태의 기준은 URL 쿼리(gender, color)다.
// 별도 스토어를 두지 않으므로 직접 진입·새로고침·뒤로가기에서도 버튼 상태와 결과가 항상 일치한다.

import { useRouter, useSearchParams } from "next/navigation";
import { GENDERS, GENDER_LABEL, isGender, type Gender } from "@/lib/domain";

const COLOR_OPTIONS = [
  "블랙", "화이트", "베이지", "그레이", "네이비",
  "브라운", "레드", "블루", "그린", "핑크",
];

export const FilterBar = () => {
  const router = useRouter();
  const searchParams = useSearchParams();

  const genderParam = searchParams.get("gender") ?? "";
  const gender: Gender | null = isGender(genderParam) ? genderParam : null;
  const colors = (searchParams.get("color") ?? "").split(",").filter(Boolean);

  const applyFilter = (updates: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    params.delete("page");
    router.push(`?${params.toString()}`);
  };

  const handleGender = (value: Gender) => {
    applyFilter({ gender: gender === value ? null : value });
  };

  const handleColor = (color: string) => {
    const next = colors.includes(color)
      ? colors.filter((c) => c !== color)
      : [...colors, color];
    applyFilter({ color: next.length > 0 ? next.join(",") : null });
  };

  const handleReset = () => {
    applyFilter({ gender: null, color: null });
  };

  const hasFilter = gender !== null || colors.length > 0;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4">
      {/* 성별 */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-10 shrink-0 text-xs font-semibold text-gray-500">성별</span>
        <div className="flex flex-wrap gap-1.5">
          {GENDERS.map((value) => (
            <button
              key={value}
              onClick={() => handleGender(value)}
              aria-pressed={gender === value}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                gender === value
                  ? "border-black bg-black text-white"
                  : "border-gray-300 text-gray-600 hover:border-gray-500"
              }`}
            >
              {GENDER_LABEL[value]}
            </button>
          ))}
        </div>
      </div>

      {/* 색상 */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-10 shrink-0 text-xs font-semibold text-gray-500">색상</span>
        <div className="flex flex-wrap gap-1.5">
          {COLOR_OPTIONS.map((color) => (
            <button
              key={color}
              onClick={() => handleColor(color)}
              aria-pressed={colors.includes(color)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                colors.includes(color)
                  ? "border-purple-600 bg-purple-600 text-white"
                  : "border-gray-300 text-gray-600 hover:border-gray-500"
              }`}
            >
              {color}
            </button>
          ))}
        </div>
      </div>

      {/* 초기화 */}
      {hasFilter && (
        <button
          onClick={handleReset}
          className="self-start text-xs text-gray-400 underline hover:text-gray-700"
        >
          필터 초기화
        </button>
      )}
    </div>
  );
};
