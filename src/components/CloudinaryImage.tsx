"use client";

// src/components/CloudinaryImage.tsx
// Cloudinary loader가 적용된 next/image 래퍼.
// Cloudinary URL이면 변환 파라미터를 동적 삽입하고,
// 아닌 경우(placehold.co 등) 원본 URL에 w 쿼리만 붙인다.
//
// 로딩 중 배경색은 이 컴포넌트가 아니라 감싸는 컨테이너가 담당한다 (예: bg-gray-100).
// placeholder="blur"에 원격 URL을 넘기면 Next.js가 그 URL을 CSS 배경용 data-URI SVG 안에
// 넣는데, 배경 이미지로 쓰인 SVG는 외부 리소스를 불러오지 않아 블러가 표시되지 않는다.

import Image, { type ImageProps } from "next/image";
import { cloudinaryLoader } from "@/lib/image";

type CloudinaryImageProps = Omit<ImageProps, "loader">;

export const CloudinaryImage = ({ alt, src, ...rest }: CloudinaryImageProps) => {
  return <Image loader={cloudinaryLoader} src={src} alt={alt} {...rest} />;
};
