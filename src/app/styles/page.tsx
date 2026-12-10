import { Suspense } from "react";
import { FilterBar } from "@/components/FilterBar.client";
import { Pagination } from "@/components/Pagination.client";
import { StyleCard } from "@/components/StyleCard";
import { getCategoryById } from "@/lib/data/categories";
import { getStylesPage } from "@/lib/data/styles";
import { isGender } from "@/lib/domain";
import { getTotalPages, parsePageParam } from "@/utils/pagination";

const PAGE_SIZE = 12;

interface StylesPageProps {
  searchParams: Promise<{
    categoryId?: string;
    gender?: string;
    color?: string;
    page?: string;
  }>;
}

export default async function StylesPage({ searchParams }: StylesPageProps) {
  const params = await searchParams;
  const { categoryId, color } = params;
  // 허용값이 아닌 gender는 무시한다 (URL 직접 수정 대비)
  const gender = params.gender && isGender(params.gender) ? params.gender : undefined;
  const page = parsePageParam(params.page);

  // 카테고리명과 스타일 목록은 서로 독립이라 동시에 조회한다
  const [category, { styles, total }] = await Promise.all([
    categoryId ? getCategoryById(categoryId) : null,
    getStylesPage({
      categoryId,
      gender,
      color,
      page,
      limit: PAGE_SIZE,
    }),
  ]);
  const title = category?.name ?? "전체 스타일";

  // 범위를 벗어난 page로 들어와도 페이지네이션이 마지막 페이지를 가리키도록 보정
  const totalPages = getTotalPages(total, PAGE_SIZE);
  const safePage = Math.min(page, totalPages);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <p className="mt-0.5 text-sm text-gray-500">{total}개의 스타일</p>
      </div>

      <Suspense>
        <FilterBar />
      </Suspense>

      {styles.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-20 text-gray-400">
          <span className="text-4xl">🔍</span>
          <p className="text-sm">조건에 맞는 스타일이 없어요</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {styles.map((style) => (
              <StyleCard key={style.id} style={style} />
            ))}
          </div>

          <Suspense>
            <Pagination currentPage={safePage} totalPages={totalPages} />
          </Suspense>
        </>
      )}
    </div>
  );
}
