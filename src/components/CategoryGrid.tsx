// src/components/CategoryGrid.tsx — Server Component
// 카테고리는 단순 이동이므로 버튼 + router.push 대신 링크로 렌더링한다
// (프리페치, 새 탭 열기, 스크린 리더의 링크 인식이 그대로 동작한다).

import Link from "next/link";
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
          <span className="text-2xl" aria-hidden="true">{CATEGORY_ICONS[cat.id] ?? "🏷️"}</span>
          <span className="text-xs font-medium">{cat.name}</span>
        </Link>
      ))}
    </div>
  );
};
