"use client";

import { useEffect } from "react";

interface ErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ProductError({ error, reset }: ErrorProps) {
  // 운영에서는 서버 에러 메시지가 가려진 영문 문구로 오므로 화면에는 고정 문구만 보여준다.
  // digest는 서버 로그(instrumentation.ts의 onRequestError)와 대조할 수 있도록 화면과 콘솔에 남긴다.
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex flex-col items-center gap-4 py-20">
      <span className="text-4xl">⚠️</span>
      <p className="text-sm text-gray-600">상품 정보를 불러오는 중 오류가 발생했어요</p>
      <button
        onClick={reset}
        className="rounded-full bg-black px-6 py-2 text-sm font-medium text-white hover:bg-gray-800"
      >
        다시 시도
      </button>
      {error.digest && (
        <p className="text-xs text-gray-400">오류 코드: {error.digest}</p>
      )}
    </div>
  );
}
