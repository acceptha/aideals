import { Suspense } from "react";
import { redirect } from "next/navigation";
import { FilterBar } from "@/components/FilterBar.client";
import { Pagination } from "@/components/Pagination.client";
import { StyleCard } from "@/components/StyleCard";
import { getCategoryById } from "@/lib/data/categories";
import { getStylesPage } from "@/lib/data/styles";
import { isGender } from "@/lib/domain";
import { buildPageHref, getTotalPages, parsePageParam } from "@/utils/pagination";
import { firstParam, type PageSearchParams } from "@/utils/searchParams";

const PAGE_SIZE = 12;

interface StylesPageProps {
  searchParams: Promise<PageSearchParams>;
}

export default async function StylesPage({ searchParams }: StylesPageProps) {
  const params = await searchParams;
  // 같은 키가 반복되면(?color=a&color=b) 배열로 오므로 첫 값만 쓴다.
  // FilterBar가 URLSearchParams.get으로 읽는 값과 같아서 버튼 상태와 결과가 어긋나지 않는다
  const categoryId = firstParam(params.categoryId);
  const color = firstParam(params.color);
  // 허용값이 아닌 gender는 무시한다 (URL 직접 수정 대비)
  const genderParam = firstParam(params.gender);
  const gender = genderParam && isGender(genderParam) ? genderParam : undefined;
  const page = parsePageParam(firstParam(params.page));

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

  // 마지막 페이지를 넘어선 요청은 다른 쿼리를 유지한 채 마지막 페이지로 보낸다.
  // totalPages는 최소 1이므로 0건이어도 1페이지에서 멈춘다 (redirect 반복 없음)
  const totalPages = getTotalPages(total, PAGE_SIZE);
  if (page > totalPages) {
    redirect(buildPageHref("/styles", params, totalPages));
  }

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
            <Pagination currentPage={page} totalPages={totalPages} />
          </Suspense>
        </>
      )}
    </div>
  );
}
