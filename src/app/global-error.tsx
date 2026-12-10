"use client";

// 루트 레이아웃(layout.tsx) 자체에서 에러가 나면 app/error.tsx가 잡지 못한다.
// 이 파일이 루트 레이아웃을 대체하므로 <html>, <body>를 직접 렌더링하고,
// 레이아웃의 Provider(SessionProvider 등)에 의존하는 컴포넌트는 가져오지 않는다.

import { useEffect } from "react";
import "./globals.css";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

const GlobalError = ({ error, reset }: GlobalErrorProps) => {
  // 화면에는 고정 문구만 보여준다. 서버 쪽 원인은 instrumentation.ts의 onRequestError 로그에서 digest로 찾는다.
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="ko">
      <body className="min-h-screen bg-gray-50 antialiased">
        <div className="flex flex-col items-center gap-4 py-20">
          <span className="text-4xl">⚠️</span>
          <p className="text-sm text-gray-600">오류가 발생했어요</p>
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
      </body>
    </html>
  );
};

export default GlobalError;
