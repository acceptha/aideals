// src/components/StyleCard.tsx — Server Component

import Link from "next/link";
import { CloudinaryImage } from "@/components/CloudinaryImage";
import { Badge } from "@/components/ui/Badge";
import { GENDER_LABEL, SEASON_LABEL } from "@/lib/domain";
import type { CelebStyle } from "@/types";

interface StyleCardProps {
  style: CelebStyle;
}

export const StyleCard = ({ style }: StyleCardProps) => {
  return (
    <Link href={`/styles/${style.id}`} className="group flex flex-col gap-2">
      <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl bg-gray-100">
        <CloudinaryImage
          src={style.imageUrl}
          alt={`${style.celebName} 스타일`}
          fill
          className="object-cover transition-transform duration-300 group-hover:scale-105"
          // 컨테이너 max-w-5xl(1024px) - px-4 = 992px, gap-4. 2 / 4(md)열 그리드 기준
          sizes="(min-width: 1024px) 236px, (min-width: 768px) calc(25vw - 20px), calc(50vw - 24px)"
        />
      </div>
      <div className="flex flex-col gap-1 px-1">
        <p className="text-sm font-semibold text-gray-900">{style.celebName}</p>
        <div className="flex flex-wrap gap-1">
          <Badge label={GENDER_LABEL[style.gender] ?? style.gender} variant="gender" />
          <Badge label={SEASON_LABEL[style.season] ?? style.season} variant="season" />
          {style.colors.slice(0, 2).map((color) => (
            <Badge key={color} label={color} variant="tag" />
          ))}
        </div>
      </div>
    </Link>
  );
};
