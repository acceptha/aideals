import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // vi.clearAllMocks()는 mockResolvedValue 등으로 넣은 구현을 지우지 않는다.
    // 테스트마다 구현까지 초기화해 앞 테스트의 응답이 다음 테스트로 새지 않게 한다.
    mockReset: true,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    exclude: ["node_modules", ".next"],
    coverage: {
      provider: "v8",
      include: [
        "src/lib/scraper/**",
        "src/lib/api/**",
        "src/lib/admin/**",
        "src/lib/data/**",
        "src/lib/cache.ts",
        "src/utils/**",
        "src/app/admin/**",
        "src/app/api/**",
      ],
      // 페이지·컴포넌트(.tsx)는 JSX 변환 플러그인이 없어 커버리지 파서가 읽지 못한다. 서버 코드(.ts)만 집계한다
      exclude: ["**/*.test.ts", "**/*.test.tsx", "**/*.d.ts", "**/__fixtures__/**", "src/app/**/*.tsx"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
