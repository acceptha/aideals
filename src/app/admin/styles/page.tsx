import { Suspense } from "react";
import { Pagination } from "@/components/Pagination.client";
import { ADMIN_PAGE_SIZE, getAdminCategories, getAdminStyles } from "@/lib/data/admin";
import { getTotalPages, parsePageParam } from "@/utils/pagination";
import { StyleManager } from "./StyleManager.client";

interface AdminStylesPageProps {
  searchParams: Promise<{ page?: string }>;
}

export default async function AdminStylesPage({ searchParams }: AdminStylesPageProps) {
  const page = parsePageParam((await searchParams).page);
  const [styles, categories] = await Promise.all([
    getAdminStyles(page),
    getAdminCategories(),
  ]);

  const categoryOptions = categories.map((c) => ({ id: c.id, name: c.name }));
  return (
    <div className="flex flex-col gap-6">
      <StyleManager initialData={styles.rows} categories={categoryOptions} />
      <Suspense>
        <Pagination currentPage={page} totalPages={getTotalPages(styles.total, ADMIN_PAGE_SIZE)} />
      </Suspense>
    </div>
  );
}
