"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { PRODUCT_SORT_LABEL, PRODUCT_SORTS, type ProductSort } from "@/lib/domain";

interface ProductSortBarProps {
  currentSort: ProductSort;
}

export const ProductSortBar = ({ currentSort }: ProductSortBarProps) => {
  const router = useRouter();
  const searchParams = useSearchParams();

  const handleSort = (value: ProductSort) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("sort", value);
    router.push(`?${params.toString()}`);
  };

  return (
    <div className="flex flex-wrap gap-1.5">
      {PRODUCT_SORTS.map((sort) => (
        <button
          key={sort}
          onClick={() => handleSort(sort)}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            currentSort === sort
              ? "border-purple-600 bg-purple-600 text-white"
              : "border-gray-300 text-gray-600 hover:border-gray-500"
          }`}
        >
          {PRODUCT_SORT_LABEL[sort]}
        </button>
      ))}
    </div>
  );
};
