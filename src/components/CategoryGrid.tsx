// src/components/CategoryGrid.tsx — Server Component
// 카테고리는 단순 이동이므로 버튼 + router.push 대신 링크로 렌더링한다
// (프리페치, 새 탭 열기, 스크린 리더의 링크 인식이 그대로 동작한다).

import Link from "next/link";
import { CloudinaryImage } from "@/components/CloudinaryImage";
import { isHttpUrl } from "@/lib/domain";
import type { Category } from "@/types";

interface CategoryGridProps {
  categories: Category[];
}

const CATEGORY_ICONS: Record<string, string> = {
  "seed-cat-outer": "🧥",
  "seed-cat-top": "👕",
  "seed-cat-bottom": "👖",
  "seed-cat-dress": "👗",
  "seed-cat-shoes": "👟",
  "seed-cat-bag": "👜",
};

export const CategoryGrid = ({ categories }: CategoryGridProps) => {
  return (
    <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
      {categories.map((cat) => (
        <Link
          key={cat.id}
          href={`/styles?categoryId=${cat.id}`}
          className="flex flex-col items-center gap-2 rounded-xl border-2 border-gray-200 bg-white p-4 text-gray-700 transition-all hover:border-black hover:bg-black hover:text-white"
        >
          {/* 관리자가 등록한 아이콘이 있으면 우선 사용한다. 검증 이전에 저장된 http(s) 외 값은 이모지로 대체한다 */}
          {cat.iconUrl && isHttpUrl(cat.iconUrl) ? (
            <CloudinaryImage
              src={cat.iconUrl}
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 object-contain"
            />
          ) : (
            <span className="text-2xl" aria-hidden="true">{CATEGORY_ICONS[cat.id] ?? "🏷️"}</span>
          )}
          <span className="text-xs font-medium">{cat.name}</span>
        </Link>
      ))}
    </div>
  );
};
