import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  skipWaiting: true,
});

/** 모든 응답에 붙이는 기본 보안 헤더 */
const SECURITY_HEADERS = [
  // 다른 사이트의 iframe 안에 넣지 못하게 한다 (클릭재킹 방지)
  { key: "X-Frame-Options", value: "DENY" },
  // 브라우저가 Content-Type을 추측해 실행하지 않게 한다
  { key: "X-Content-Type-Options", value: "nosniff" },
  // 외부 사이트로 나갈 때 경로·쿼리는 빼고 출처만 전달한다
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // 렌더링·로그인에 영향이 없는 지시어만 둔다. script-src/style-src는 nonce가 필요하고,
  // form-action은 폼 제출 뒤의 리다이렉트에도 적용돼 OAuth 로그인을 막을 수 있어 넣지 않는다.
  // frame-ancestors는 최신 브라우저에서 X-Frame-Options를 대체한다 (구형 브라우저용으로 둘 다 유지)
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  },
  // 2년간 HTTPS만 사용 (브라우저는 HTTP 응답의 이 헤더를 무시하므로 로컬 개발에는 영향 없음)
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: SECURITY_HEADERS }],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "placehold.co",
      },
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
    ],
  },
};

export default withPWA(nextConfig);
